import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyShiprocketTransaction,
  isShipmentRelated,
  SHIPROCKET_TRANSACTION_CATEGORY
} from '../services/shiprocketClassifier.js';
import {
  matchesTenantStore,
  matchesPickupScope,
  getCanonicalShipmentId,
  calculateUniversalShiprocketCost,
  allocateShipmentCostToSkus
} from '../services/universalShiprocketBillingEngine.js';

test('Universal Shiprocket Billing Engine: Comprehensive Multi-Tenant & SaaS Test Suite', async (t) => {

  await t.test('1. Dynamic Store Mapping via API Channel ID', () => {
    const storeConfig = {
      channelRules: [{ channelId: 'chan_shopify_101', matchRequirement: 'CHANNEL_ONLY' }]
    };
    const validRecord = { channel_id: 'chan_shopify_101', order_id: '1001' };
    const invalidRecord = { channel_id: 'chan_amazon_500', order_id: '1002' };

    assert.strictEqual(matchesTenantStore(validRecord, storeConfig), true);
    assert.strictEqual(matchesTenantStore(invalidRecord, storeConfig), false);
  });

  await t.test('2. Order Prefix is NOT required for store matching', () => {
    const storeConfig = {
      channels: ['101', '102']
    };
    // No order prefix at all
    const record = { channel_id: '101', order_id: '88721' };
    assert.strictEqual(matchesTenantStore(record, storeConfig), true);
  });

  await t.test('3. Order Prefix works ONLY as tenant-configured fallback rule', () => {
    const storeConfig = {
      orderPrefixRule: 'LX-'
    };
    const matchingOrder = { order_id: 'LX-90112', channel_id: 'custom' };
    const nonMatchingOrder = { order_id: 'AZ-44122', channel_id: 'custom' };

    assert.strictEqual(matchesTenantStore(matchingOrder, storeConfig), true);
    assert.strictEqual(matchesTenantStore(nonMatchingOrder, storeConfig), false);
  });

  await t.test('4. Passbook Debit + Credit Netting per shipment', () => {
    const transactions = [
      {
        transaction_id: 'tx_1',
        awb_code: 'AWB_1001',
        transaction_type: 'DEBIT',
        transaction_description: 'Forward freight charge',
        amount: 60.0
      },
      {
        transaction_id: 'tx_2',
        awb_code: 'AWB_1001',
        transaction_type: 'CREDIT',
        transaction_description: 'Dispute credit approved for excess freight',
        amount: 10.0
      }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 1);
    assert.strictEqual(result.totalNetCost, 50.0); // 60 - 10 = 50
    assert.strictEqual(result.historicalAllInRate, 50.0);
  });

  await t.test('5. Distinct AWB Denominator (not transaction row count)', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_A', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 50.0 },
      { transaction_id: 'tx_2', awb_code: 'AWB_A', transaction_type: 'DEBIT', transaction_description: 'Weight discrepancy', amount: 15.0 },
      { transaction_id: 'tx_3', awb_code: 'AWB_A', transaction_type: 'DEBIT', transaction_description: 'COD collection fee', amount: 5.0 },
      { transaction_id: 'tx_4', awb_code: 'AWB_B', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 60.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.diagnostics.totalRawTransactions, 4);
    assert.strictEqual(result.sampleSize, 2); // 2 distinct AWBs: AWB_A and AWB_B
    assert.strictEqual(result.totalNetCost, 130.0); // (50 + 15 + 5) + 60 = 130
    assert.strictEqual(result.historicalAllInRate, 65.0); // 130 / 2 = 65.00
  });

  await t.test('6. Zero-Net Shipment Behavior (100% reversed shipments excluded from charged count)', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_ACTIVE', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 60.0 },
      { transaction_id: 'tx_2', awb_code: 'AWB_CANCELLED', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 55.0 },
      { transaction_id: 'tx_3', awb_code: 'AWB_CANCELLED', transaction_type: 'CREDIT', transaction_description: 'Freight refund / cancellation reversal', amount: 55.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 1); // Only AWB_ACTIVE is qualified charged shipment
    assert.strictEqual(result.diagnostics.zeroNetShipmentCount, 1); // AWB_CANCELLED netted to 0
    assert.strictEqual(result.historicalAllInRate, 60.0);
  });

  await t.test('7. Unrelated Non-Shipment Services Excluded (Wallet recharge, subscriptions)', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_1', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 55.0 },
      { transaction_id: 'tx_2', transaction_type: 'CREDIT', transaction_description: 'Payment gateway wallet recharge', amount: 5000.0 },
      { transaction_id: 'tx_3', transaction_type: 'DEBIT', transaction_description: 'Shiprocket Engage Pro Monthly Subscription', amount: 1999.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 1);
    assert.strictEqual(result.diagnostics.excludedNonShipmentCount, 2);
    assert.strictEqual(result.totalNetCost, 55.0);
    assert.strictEqual(result.historicalAllInRate, 55.0);
  });

  await t.test('8. RTO Included Once in Net Historical Cost (Zero Double-Count)', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_DELIVERED', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 60.0 },
      { transaction_id: 'tx_2', awb_code: 'AWB_RTO', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 60.0 },
      { transaction_id: 'tx_3', awb_code: 'AWB_RTO', transaction_type: 'DEBIT', transaction_description: 'RTO return freight charge', amount: 60.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 2);
    assert.strictEqual(result.totalNetCost, 180.0);
    assert.strictEqual(result.historicalAllInRate, 90.0); // (60 + 120) / 2 = 90
    assert.strictEqual(result.forwardBenchmark, 60.0); // 120 / 2 = 60
    assert.strictEqual(result.embeddedRtoCost, 30.0); // 60 / 2 = 30
    assert.strictEqual(result.forwardBenchmark + result.embeddedRtoCost, result.historicalAllInRate);
  });

  await t.test('9. Multi-AWB Order (One order with 2 physical packages)', () => {
    const transactions = [
      { transaction_id: 'tx_1', order_id: 'ORD_99', awb_code: 'AWB_PKG_1', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 50.0 },
      { transaction_id: 'tx_2', order_id: 'ORD_99', awb_code: 'AWB_PKG_2', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 50.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 2); // 2 distinct packages / AWBs
    assert.strictEqual(result.historicalAllInRate, 50.0);
  });

  await t.test('10. Multi-SKU Shipment Fair Allocation', () => {
    const shipment = { awb: 'AWB_MULTI', netCost: 90.0 };
    const lineItems = [
      { sku: 'SKU_SHIRT', quantity: 1 },
      { sku: 'SKU_JEANS', quantity: 2 }
    ];

    const allocations = allocateShipmentCostToSkus(shipment, lineItems);
    assert.strictEqual(allocations.length, 2);
    assert.strictEqual(allocations[0].sku, 'SKU_SHIRT');
    assert.strictEqual(allocations[0].allocatedCost, 30.0); // 1/3 of 90
    assert.strictEqual(allocations[1].sku, 'SKU_JEANS');
    assert.strictEqual(allocations[1].allocatedCost, 60.0); // 2/3 of 90
  });

  await t.test('11. Multi-Warehouse Pickup Scope Filtering', () => {
    const pickupConfig = {
      scopeMode: 'PRIMARY_ONLY',
      primaryPickupLocation: 'Central Warehouse Mumbai'
    };

    const mumbaiRecord = { pickup_location: 'Central Warehouse Mumbai', awb_code: 'AWB_MUM' };
    const delhiRecord = { pickup_location: 'Dropship Supplier Delhi', awb_code: 'AWB_DEL' };

    assert.strictEqual(matchesPickupScope(mumbaiRecord, pickupConfig), true);
    assert.strictEqual(matchesPickupScope(delhiRecord, pickupConfig), false);
  });

  await t.test('12. Passbook-Unavailable Fallback (Level 2 Ledger)', () => {
    const ledgerRecords = [
      { awb_code: 'AWB_1', forward_freight: 50.0, rto_freight: 0.0, gst_deducted: 9.0, total_deductions: 59.0 },
      { awb_code: 'AWB_2', forward_freight: 50.0, rto_freight: 50.0, gst_deducted: 18.0, total_deductions: 118.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions: [], ledgerRecords });
    assert.strictEqual(result.fallbackTier, 'LEVEL_2_SHIPROCKET_LEDGER');
    assert.strictEqual(result.sampleSize, 2);
    assert.strictEqual(result.historicalAllInRate, 88.5); // (59 + 118) / 2 = 88.50
  });

  await t.test('13. Multi-Tenant Simulation with 3 Fictitious Unrelated Brands', () => {
    // Brand A: GadgetVault (Channel-only matching, low shipping cost)
    const tenantA_Tx = [
      { transaction_id: 'tx_a1', channel_id: 'chan_gv_1', awb_code: 'GV_101', transaction_type: 'DEBIT', transaction_description: 'Surface freight', amount: 45.0 },
      { transaction_id: 'tx_a2', channel_id: 'chan_gv_1', awb_code: 'GV_102', transaction_type: 'DEBIT', transaction_description: 'Surface freight', amount: 45.0 }
    ];
    const resA = calculateUniversalShiprocketCost({
      transactions: tenantA_Tx,
      storeConfig: { channelRules: [{ channelId: 'chan_gv_1', matchRequirement: 'CHANNEL_ONLY' }] }
    });
    assert.strictEqual(resA.historicalAllInRate, 45.0);

    // Brand B: LuxeApparel (Prefix config matching, high return cost)
    const tenantB_Tx = [
      { transaction_id: 'tx_b1', order_id: 'LX-1', awb_code: 'LX_201', transaction_type: 'DEBIT', transaction_description: 'Air express freight', amount: 80.0 },
      { transaction_id: 'tx_b2', order_id: 'LX-2', awb_code: 'LX_202', transaction_type: 'DEBIT', transaction_description: 'Air express freight', amount: 80.0 },
      { transaction_id: 'tx_b3', order_id: 'LX-2', awb_code: 'LX_202', transaction_type: 'DEBIT', transaction_description: 'RTO air return charge', amount: 80.0 }
    ];
    const resB = calculateUniversalShiprocketCost({
      transactions: tenantB_Tx,
      storeConfig: { orderPrefixRule: 'LX-' }
    });
    assert.strictEqual(resB.historicalAllInRate, 120.0); // (80 + 160) / 2 = 120.00

    // Brand C: PureOrganics (Multi-warehouse pickup filtering)
    const tenantC_Tx = [
      { transaction_id: 'tx_c1', pickup_location: 'Organic Farm Hub', awb_code: 'PO_301', transaction_type: 'DEBIT', transaction_description: 'Cold freight', amount: 95.0 },
      { transaction_id: 'tx_c2', pickup_location: 'Third Party Supplier', awb_code: 'PO_302', transaction_type: 'DEBIT', transaction_description: 'Cold freight', amount: 150.0 }
    ];
    const resC = calculateUniversalShiprocketCost({
      transactions: tenantC_Tx,
      pickupConfig: { scopeMode: 'PRIMARY_ONLY', primaryPickupLocation: 'Organic Farm Hub' }
    });
    assert.strictEqual(resC.sampleSize, 1);
    assert.strictEqual(resC.historicalAllInRate, 95.0);
  });

  await t.test('14. Zero Hardcoded Tenant Strings in Universal Code', () => {
    const universalClassifierStr = classifyShiprocketTransaction.toString();
    const universalEngineStr = calculateUniversalShiprocketCost.toString();

    assert.strictEqual(universalClassifierStr.includes('buddhaji'), false);
    assert.strictEqual(universalClassifierStr.includes('B26'), false);
    assert.strictEqual(universalEngineStr.includes('buddhaji'), false);
    assert.strictEqual(universalEngineStr.includes('B26'), false);
  });

  await t.test('15. PASSBOOK wins over LEDGER when healthy', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_PB_1', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 64.0 },
      { transaction_id: 'tx_2', awb_code: 'AWB_PB_2', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 66.0 }
    ];
    const ledgerRecords = [
      { awb_code: 'AWB_LEG_1', forward_freight: 80.0, rto_freight: 0.0, gst_deducted: 14.4, total_deductions: 94.4 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions, ledgerRecords });
    assert.strictEqual(result.fallbackTier, 'LEVEL_1_PASSBOOK');
    assert.strictEqual(result.sampleSize, 2);
    assert.strictEqual(result.historicalAllInRate, 65.0); // (64 + 66) / 2 = 65
  });

  await t.test('16. Negative-Net Shipment Handling (Excluded from charged denominator)', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_POS', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 60.0 },
      { transaction_id: 'tx_2', awb_code: 'AWB_OVER_REFUND', transaction_type: 'DEBIT', transaction_description: 'Forward freight', amount: 30.0 },
      { transaction_id: 'tx_3', awb_code: 'AWB_OVER_REFUND', transaction_type: 'CREDIT', transaction_description: 'Dispute goodwill credit', amount: 50.0 }
    ];

    const result = calculateUniversalShiprocketCost({ transactions });
    assert.strictEqual(result.sampleSize, 1); // Only AWB_POS is positive net
    assert.strictEqual(result.diagnostics.negativeNetShipmentCount, 1);
    assert.strictEqual(result.historicalAllInRate, 60.0);
  });

  await t.test('17. Unknown Classification Surfacing (Low/Diagnostic safety)', () => {
    const unkTx = { transaction_id: 'tx_u', description: 'Miscellaneous custom adjustment charge', amount: 12.0 };
    const classification = classifyShiprocketTransaction(unkTx);
    assert.strictEqual(classification.category, SHIPROCKET_TRANSACTION_CATEGORY.UNKNOWN);
  });

  await t.test('18. Multi-tenant Custom Pickup Scope Whitelisting', () => {
    const pickupConfig = {
      scopeMode: 'CUSTOM',
      pickupLocations: ['Facility East', 'Facility North']
    };
    const east = { pickup_location: 'Facility East' };
    const south = { pickup_location: 'Facility South' };

    assert.strictEqual(matchesPickupScope(east, pickupConfig), true);
    assert.strictEqual(matchesPickupScope(south, pickupConfig), false);
  });

  await t.test('19. Fallback Reason and Tier Transparency', () => {
    const result = calculateUniversalShiprocketCost({
      transactions: [],
      ledgerRecords: [{ awb_code: 'A1', total_deductions: 75.0, forward_freight: 60.0, rto_freight: 0.0, gst_deducted: 15.0 }]
    });
    assert.strictEqual(result.fallbackTier, 'LEVEL_2_SHIPROCKET_LEDGER');
    assert.strictEqual(result.diagnostics.fallbackTierUsed, 'LEVEL_2_SHIPROCKET_LEDGER');
    assert.strictEqual(result.historicalAllInRate, 75.0);
  });

  await t.test('20. No Extra GST, RTO, or COD Added on Top of Net Rate', () => {
    const transactions = [
      { transaction_id: 'tx_1', awb_code: 'AWB_1', transaction_type: 'DEBIT', transaction_description: 'Forward freight (GST incl)', amount: 70.0 }
    ];
    const result = calculateUniversalShiprocketCost({ transactions });
    // Exactly 70, not 70 * 1.18 or 70 + RTO
    assert.strictEqual(result.historicalAllInRate, 70.0);
  });
});

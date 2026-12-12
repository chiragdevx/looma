import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { executeAsync, queryAllAsync, queryOneAsync } from '../db/database.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

describe('LOOMA Live Actuals Accounting Event Ledger & Transparency Test Suite', () => {
  const testTenantId = `test_live_actuals_${Date.now()}`;

  before(async () => {
    // 1. Setup Tenant and Products with Landed COGS
    await executeAsync(
      `INSERT INTO products (id, sku, name, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate, tenant_id, created_at)
       VALUES 
       (?, 'SKU-LIVE-A', 'Live Test Product A', 150.00, 130.00, 20.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z'),
       (?, 'SKU-LIVE-B', 'Live Test Product B', 250.00, 220.00, 30.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z')`,
      [`prod_live_a_${Date.now()}`, testTenantId, `prod_live_b_${Date.now()}`, testTenantId]
    );

    // 2. Setup Effective-Dated Cost History
    await executeAsync(
      `INSERT INTO product_cost_history (id, product_id, sku, landed_cogs, sourcing_cost, effective_from, created_at, updated_at, tenant_id)
       VALUES 
       ('pch_1', 'prod_live_a', 'SKU-LIVE-A', 150.00, 130.00, '2026-08-01', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', ?),
       ('pch_2', 'prod_live_b', 'SKU-LIVE-B', 250.00, 220.00, '2026-08-01', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', ?)`,
      [testTenantId, testTenantId]
    );

    // 3. Setup Placed Shopify Orders in Date Range 2026-08-10
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, product_id, date, sku, product_name, total_gmv, subtotal_price, total_tax, quantity, payment_gateway, tenant_id, created_at)
       VALUES 
       ('so_live_1', 'ORD-LIVE-001', 'prod_live_a', '2026-08-10', 'SKU-LIVE-A', 'Live Test Product A', 1000.00, 1000.00, 0.00, 2, 'Prepaid', ?, '2026-08-10T10:00:00Z'),
       ('so_live_2', 'ORD-LIVE-002', 'prod_live_b', '2026-08-10', 'SKU-LIVE-B', 'Live Test Product B', 1500.00, 1500.00, 0.00, 1, 'COD', ?, '2026-08-10T11:00:00Z')`,
      [testTenantId, testTenantId]
    );

    // 4. Setup Shiprocket Deliveries and Charges (ORD-LIVE-001 Delivered, ORD-LIVE-002 RTO DELIVERED)
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, sku, payment_mode, order_date, status, forward_freight, rto_freight, cod_charges, gst_deducted, total_deductions, updated_at, tenant_id)
       VALUES 
       ('sr_live_1', 'AWB-LIVE-1', 'ORD-LIVE-001', 'SKU-LIVE-A', 'Prepaid', '2026-08-10', 'DELIVERED', 60.00, 0.00, 0.00, 10.80, 70.80, '2026-08-14T12:00:00Z', ?),
       ('sr_live_2', 'AWB-LIVE-2', 'ORD-LIVE-002', 'SKU-LIVE-B', 'COD', '2026-08-10', 'RTO DELIVERED', 60.00, 50.00, 15.00, 22.50, 147.50, '2026-08-16T15:00:00Z', ?)`,
      [testTenantId, testTenantId]
    );

    // 5. Setup Meta Marketing Insights Spend
    await executeAsync(
      `INSERT INTO meta_insights (id, date, campaign_id, campaign_name, adset_id, adset_name, spend_base, impressions, clicks, purchases, tenant_id, created_at)
       VALUES 
       ('meta_live_1', '2026-08-10', 'c_live_1', 'Live Campaign [SKU-LIVE-A]', 'as_live_1', 'Adset A', 400.00, 1000, 50, 2, ?, '2026-08-10T12:00:00Z')`,
      [testTenantId]
    );
  });

  after(async () => {
    // Cleanup Test Tenant Records
    await executeAsync(`DELETE FROM products WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM product_cost_history WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM shopify_orders WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM shiprocket_ledger WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM meta_insights WHERE tenant_id = ?`, [testTenantId]);
  });

  it('1. Live Actuals recognizes Gross Sales and Gross COGS on Sale Event Date', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-25'
    });

    assert.ok(data.pnl?.liveActuals, 'Live Actuals P&L must exist');
    const la = data.pnl.liveActuals.portfolio;

    // Gross Sales Placed = ₹1000 + ₹1500 = ₹2500
    assert.strictEqual(la.grossSalesActivity, 2500.00, 'Gross sales activity must equal total placed GMV');

    // Gross COGS Placed = (2 units × ₹150) + (1 unit × ₹250) = ₹300 + ₹250 = ₹550
    assert.strictEqual(la.grossCogsActivity, 550.00, 'Gross COGS activity must equal total placed units × effective landed cost');
  });

  it('2. Terminal Final RTO posts Revenue Reversal and COGS Reversal on RTO Date', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-25'
    });

    const la = data.pnl.liveActuals.portfolio;

    // RTO Revenue Reversal on ORD-LIVE-002 = ₹1500.00
    assert.strictEqual(la.rtoReturnsReversal, 1500.00, 'RTO revenue reversal must equal original allocated GMV of terminal RTO');

    // RTO COGS Reversal on ORD-LIVE-002 = 1 unit × ₹250.00 = ₹250.00
    assert.strictEqual(la.rtoCogsReversal, 250.00, 'RTO COGS reversal must equal original recognized COGS of terminal RTO');

    // Net Sales Activity = ₹2500 - ₹1500 = ₹1000.00
    assert.strictEqual(la.netSalesActivity, 1000.00, 'Net sales activity must equal Gross Sales − RTO Reversals');

    // Net Activity COGS = ₹550 - ₹250 = ₹300.00
    assert.strictEqual(la.netCogsActivity, 300.00, 'Net Activity COGS must equal Gross COGS − RTO COGS Reversals');
  });

  it('3. Actual Logistics charges deduct when posted and compute Live CM1, CM2, CM3 and EBITDA', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-25'
    });

    const la = data.pnl.liveActuals.portfolio;

    // Actual Logistics = ₹70.80 (Delivered) + ₹147.50 (RTO) = ₹218.30
    assert.strictEqual(la.actualLogistics, 218.30, 'Actual logistics must match Shiprocket total deductions');

    // Packaging Cost = 2 units * ₹20 + 1 unit * ₹30 = ₹70.00 (burned on all placed units)
    assert.strictEqual(la.grossPackagingActivity, 70.00, 'Gross Packaging Activity must match unit packaging * placed units');

    // Ex-GST Net Sales = ₹1000 / 1.05 = ₹952.38 (output GST ₹47.62 is remitted, not earned)
    assert.strictEqual(la.outputGstActivity, 47.62, 'Output GST must be removed from net sales at the product slab');
    assert.strictEqual(la.netSalesExGst, 952.38, 'Ex-GST net sales must equal Net Sales / (1 + GST slab)');

    // CM1 Activity = Ex-GST Net Sales (₹952.38) − Net COGS (₹300) - Packaging (₹70) = ₹582.38
    assert.strictEqual(la.cm1Activity, 582.38, 'CM1 Activity must equal ex-GST Net Sales − Net COGS − Packaging Cost');

    // PG Fees = 2% on Prepaid Placed (₹1000) = ₹20.00 (product rate)
    // Checkout Fees = 0.65% on Total Placed (₹2500) = ₹16.25 (product rate)
    assert.strictEqual(la.actualPgFees, 20.00, 'PG fees must use the configured product rate on prepaid GMV');
    assert.strictEqual(la.actualCheckoutFees, 16.25, 'Checkout fees must use the configured product rate on placed GMV');
    const totalFees = la.actualPgFees + la.actualCheckoutFees;

    // Verified courier GST (₹10.80 + ₹22.50) is input credit, so the courier cost is ₹218.30 − ₹33.30 = ₹185.00
    assert.strictEqual(la.actualLogisticsNetOfGst, 185.00, 'Courier cost must exclude verified courier GST');

    // CM2 Activity = CM1 (₹582.38) − Courier ex-GST (₹185.00) − Fees
    assert.strictEqual(la.cm2Activity, Number((582.38 - 185.00 - totalFees).toFixed(2)), 'CM2 Activity must equal CM1 − Logistics − Fees');

    // CM3 Activity = CM2 − Meta Total Spend (₹400.00 base + 18% GST ₹72.00 = ₹472.00)
    assert.strictEqual(la.actualMetaSpend, 472.00, 'Actual Meta spend must include 18% GST');
    assert.strictEqual(la.cm3Activity, Number((la.cm2Activity - 472.00).toFixed(2)), 'CM3 Activity must equal CM2 − Meta Total Spend (incl. 18% GST)');
    assert.strictEqual(la.liveOperatingEbitda, la.cm3Activity, 'Live Operating EBITDA must equal CM3 Activity (pre-overheads)');
  });

  it('4. Actual ROI and Projected ROI formulas use strictly invested costs as denominator', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-25'
    });

    const la = data.pnl.liveActuals.portfolio;
    const proj = data.pnl.projected.portfolio;

    // Actual ROI = (Live EBITDA / Actual Invested Cost) * 100
    const actualInvestedCost = la.netCogsActivity + (la.grossPackagingActivity || 0) + la.actualLogisticsNetOfGst + (la.actualPgFees || 0) + (la.actualCheckoutFees || 0) + la.actualMetaSpend;
    const expectedActualRoi = Number(((la.liveOperatingEbitda / actualInvestedCost) * 100).toFixed(1));
    assert.strictEqual(la.actualRoi, expectedActualRoi, 'Actual ROI must match mathematical formula');

    // Projected ROI = (Projected EBITDA / Projected Invested Cost) * 100
    const projInvestedCost = proj.projectedCogs + (proj.projectedPackaging || 0) + proj.projectedShippingNetOfGst + proj.projectedPgFees + proj.projectedCheckoutFees + proj.metaSpend;
    const expectedProjRoi = Number(((proj.projectedEbitda / projInvestedCost) * 100).toFixed(1));
    assert.strictEqual(proj.projectedRoi, expectedProjRoi, 'Projected ROI must match mathematical formula');
  });

  it('5. Projected P&L exposes Expected Freight model transparency metadata', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-25'
    });

    const metadata = data.pnl.projected.portfolio.expectedFreightMetadata;
    assert.ok(metadata, 'Expected freight metadata must be present');
    assert.ok(metadata.source && metadata.source.includes('Shiprocket'), 'Source must be Shiprocket');
    assert.ok(metadata.sampleSize > 0, 'Sample size must be non-zero');
    assert.ok(metadata.effectiveCostPerShipment > 0, 'Effective cost per shipment must be positive');
  });

  it('6. Customer refunds reduce net sales once; a refund recorded on a COD RTO is not deducted twice', async () => {
    await executeAsync(`UPDATE shopify_orders SET refunded_amount = 100 WHERE id = 'so_live_1' AND tenant_id = ?`, [testTenantId]);
    await executeAsync(`UPDATE shopify_orders SET refunded_amount = 1500 WHERE id = 'so_live_2' AND tenant_id = ?`, [testTenantId]);
    try {
      const data = await getCanonicalIntelligenceData({ tenantId: testTenantId, startDate: '2026-08-01', endDate: '2026-08-25' });
      const la = data.pnl.liveActuals.portfolio;
      assert.strictEqual(la.refundReversal, 100.00, 'Only the refund outside the RTO reversal counts');
      // Net Sales = ₹2500 − ₹1500 RTO − ₹100 refund = ₹900
      assert.strictEqual(la.netSalesActivity, 900.00);
      assert.strictEqual(la.deliveredRevenue, 900.00, 'Delivered revenue must exclude refunded value');
    } finally {
      await executeAsync(`UPDATE shopify_orders SET refunded_amount = NULL WHERE tenant_id = ?`, [testTenantId]);
    }
  });
});

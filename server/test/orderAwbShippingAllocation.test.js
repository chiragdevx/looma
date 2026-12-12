import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { executeAsync } from '../db/database.js';
import { getCanonicalIntelligenceData } from '../services/intelligenceReadService.js';

describe('Dynamic Order-Level AWB Shipping Allocation & Weight Discrepancy Test Suite', () => {
  const testTenantId = `test_dyn_shipping_${Date.now()}`;

  before(async () => {
    const prodAId = `prod_dyn_a_${Date.now()}`;
    const prodBId = `prod_dyn_b_${Date.now()}`;
    const prodCId = `prod_dyn_c_${Date.now()}`;
    const prodDId = `prod_dyn_d_${Date.now()}`;
    const prodEId = `prod_dyn_e_${Date.now()}`;

    // 1. Products setup (5 distinct test SKUs across multi-item orders)
    await executeAsync(
      `INSERT INTO products (id, sku, name, landed_cogs, sourcing_cost, packaging_cost, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate, tenant_id, created_at)
       VALUES 
       (?, 'SKU-DYN-A', 'Dynamic SKU A', 100.00, 90.00, 10.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z'),
       (?, 'SKU-DYN-B', 'Dynamic SKU B', 120.00, 110.00, 10.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z'),
       (?, 'SKU-DYN-C', 'Dynamic SKU C', 150.00, 140.00, 10.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z'),
       (?, 'SKU-DYN-D', 'Dynamic SKU D', 200.00, 180.00, 20.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z'),
       (?, 'SKU-DYN-E', 'Dynamic SKU E', 250.00, 220.00, 20.00, 0.05, 0.02, 0.0065, ?, '2026-08-01T00:00:00Z')`,
      [
        prodAId, testTenantId,
        prodBId, testTenantId,
        prodCId, testTenantId,
        prodDId, testTenantId,
        prodEId, testTenantId
      ]
    );

    // 2. Multi-Item Order 1: ORD-DYN-001 with 3 distinct items (1 unit each, total qty = 3)
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, product_id, date, sku, product_name, total_gmv, subtotal_price, total_tax, quantity, payment_gateway, tenant_id, created_at)
       VALUES 
       ('so_dyn_1', 'ORD-DYN-001', ?, '2026-08-15', 'SKU-DYN-A', 'Dynamic SKU A', 500.00, 500.00, 0.00, 1, 'Prepaid', ?, '2026-08-15T10:00:00Z'),
       ('so_dyn_2', 'ORD-DYN-001', ?, '2026-08-15', 'SKU-DYN-B', 'Dynamic SKU B', 600.00, 600.00, 0.00, 1, 'Prepaid', ?, '2026-08-15T10:00:00Z'),
       ('so_dyn_3', 'ORD-DYN-001', ?, '2026-08-15', 'SKU-DYN-C', 'Dynamic SKU C', 700.00, 700.00, 0.00, 1, 'Prepaid', ?, '2026-08-15T10:00:00Z')`,
      [prodAId, testTenantId, prodBId, testTenantId, prodCId, testTenantId]
    );

    // 3. Multi-Item Order 2: ORD-DYN-002 with 2 items (SKU D has 1 unit, SKU E has 3 units, total qty = 4)
    await executeAsync(
      `INSERT INTO shopify_orders (id, shopify_order_id, product_id, date, sku, product_name, total_gmv, subtotal_price, total_tax, quantity, payment_gateway, tenant_id, created_at)
       VALUES 
       ('so_dyn_4', 'ORD-DYN-002', ?, '2026-08-16', 'SKU-DYN-D', 'Dynamic SKU D', 800.00, 800.00, 0.00, 1, 'COD', ?, '2026-08-16T11:00:00Z'),
       ('so_dyn_5', 'ORD-DYN-002', ?, '2026-08-16', 'SKU-DYN-E', 'Dynamic SKU E', 2400.00, 2400.00, 0.00, 3, 'COD', ?, '2026-08-16T11:00:00Z')`,
      [prodDId, testTenantId, prodEId, testTenantId]
    );

    // 4. Shiprocket Ledger for ORD-DYN-001: 1 AWB (AWB-DYN-001) with ₹100 forward freight + ₹18 GST = ₹118.00
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, sku, payment_mode, order_date, status, forward_freight, rto_freight, cod_charges, gst_deducted, total_deductions, updated_at, tenant_id)
       VALUES 
       ('sr_dyn_1', 'AWB-DYN-001', 'ORD-DYN-001', 'MULTI', 'Prepaid', '2026-08-15', 'DELIVERED', 100.00, 0.00, 0.00, 18.00, 118.00, '2026-08-18T12:00:00Z', ?)`,
      [testTenantId]
    );

    // 5. Shiprocket Ledger for ORD-DYN-002: 1 AWB (AWB-DYN-002) with ₹80 forward + ₹60 RTO + ₹25.20 GST = ₹165.20
    await executeAsync(
      `INSERT INTO shiprocket_ledger (id, awb_code, order_id, sku, payment_mode, order_date, status, forward_freight, rto_freight, cod_charges, gst_deducted, total_deductions, updated_at, tenant_id)
       VALUES 
       ('sr_dyn_2', 'AWB-DYN-002', 'ORD-DYN-002', 'MULTI', 'COD', '2026-08-16', 'RTO DELIVERED', 80.00, 60.00, 0.00, 25.20, 165.20, '2026-08-20T12:00:00Z', ?)`,
      [testTenantId]
    );

    // 6. Shiprocket Passbook Late-Arriving Weight Discrepancy Debit: ₹40 debit on AWB-DYN-002
    await executeAsync(
      `INSERT INTO shiprocket_passbook (id, tenant_id, transaction_id, transaction_date, awb_code, order_id, transaction_type, category, transaction_description, amount, net_amount, is_shipment_related)
       VALUES 
       ('pb_dyn_1', ?, 'TXN-DYN-001', '2026-08-22', 'AWB-DYN-002', 'ORD-DYN-002', 'DEBIT', 'WEIGHT_DISCREPANCY', 'Discrepancy charge 0.5kg extra', 40.00, 40.00, true),
       ('pb_dyn_2', ?, 'TXN-DYN-002', '2026-09-02', 'AWB-DYN-002', 'ORD-DYN-002', 'CREDIT', 'SHIPMENT_REVERSAL', 'Weight adjustment refund', 20.00, -20.00, true)`,
      [testTenantId, testTenantId]
    );
  });

  after(async () => {
    await executeAsync(`DELETE FROM products WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM shopify_orders WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM shiprocket_ledger WHERE tenant_id = ?`, [testTenantId]);
    await executeAsync(`DELETE FROM shiprocket_passbook WHERE tenant_id = ?`, [testTenantId]);
  });

  it('correctly apportions order-level shipping fee equally among equal-quantity line items', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-31'
    });

    const products = data.pnl.liveActuals.products;
    const prodA = products.find(p => p.sku === 'SKU-DYN-A');
    const prodB = products.find(p => p.sku === 'SKU-DYN-B');
    const prodC = products.find(p => p.sku === 'SKU-DYN-C');

    assert.ok(prodA, 'SKU-DYN-A must exist');
    assert.ok(prodB, 'SKU-DYN-B must exist');
    assert.ok(prodC, 'SKU-DYN-C must exist');

    // Total shipping for ORD-DYN-001 is ₹118.00 for 3 items (1/3 each = ~₹39.33)
    const expectedEach = 118.00 / 3;
    assert.strictEqual(Math.abs(prodA.shippingFreight - expectedEach) < 0.01, true, `SKU-DYN-A freight should be ~39.33, got ${prodA.shippingFreight}`);
    assert.strictEqual(Math.abs(prodB.shippingFreight - expectedEach) < 0.01, true, `SKU-DYN-B freight should be ~39.33, got ${prodB.shippingFreight}`);
    assert.strictEqual(Math.abs(prodC.shippingFreight - expectedEach) < 0.01, true, `SKU-DYN-C freight should be ~39.33, got ${prodC.shippingFreight}`);

    const sumOrder1 = prodA.shippingFreight + prodB.shippingFreight + prodC.shippingFreight;
    assert.strictEqual(Math.abs(sumOrder1 - 118.00) <= 0.02, true, `Sum of order items must equal 118.00 (within 2 cents rounding), got ${sumOrder1}`);
  });

  it('correctly apportions shipping proportionally when line quantities differ and incorporates weight discrepancies', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-31'
    });

    const products = data.pnl.liveActuals.products;
    const prodD = products.find(p => p.sku === 'SKU-DYN-D');
    const prodE = products.find(p => p.sku === 'SKU-DYN-E');

    assert.ok(prodD, 'SKU-DYN-D must exist');
    assert.ok(prodE, 'SKU-DYN-E must exist');

    // The posted ₹40 is already a wallet deduction. It does not prove a further tax charge.
    assert.equal(prodD.shippingFreight, 51.30);
    assert.equal(prodE.shippingFreight, 153.90);
    assert.equal(prodD.courierGst, null);
    assert.equal(data.pnl.liveActuals.freightMetadata.taxEvidenceIncomplete, true);

    // Check weight discrepancy component apportionment
    // Total weight discrepancy = ₹40
    // prodD gets 40 * 0.25 = ₹10
    // prodE gets 40 * 0.75 = ₹30
    assert.strictEqual(Math.abs((prodD.weightDiscrepancy || 0) - 10.00) < 0.01, true, `SKU-DYN-D weight discrepancy should be 10.00, got ${prodD.weightDiscrepancy}`);
    assert.strictEqual(Math.abs((prodE.weightDiscrepancy || 0) - 30.00) < 0.01, true, `SKU-DYN-E weight discrepancy should be 30.00, got ${prodE.weightDiscrepancy}`);

    // Check forward and RTO freight apportionment
    // Forward freight = ₹80: prodD = 20, prodE = 60
    // RTO freight = ₹60: prodD = 15, prodE = 45
    assert.strictEqual(Math.abs((prodD.forwardFreight || 0) - 20.00) < 0.01, true, `SKU-DYN-D forward freight should be 20.00, got ${prodD.forwardFreight}`);
    assert.strictEqual(Math.abs((prodE.forwardFreight || 0) - 60.00) < 0.01, true, `SKU-DYN-E forward freight should be 60.00, got ${prodE.forwardFreight}`);
    assert.strictEqual(Math.abs((prodD.rtoFreight || 0) - 15.00) < 0.01, true, `SKU-DYN-D RTO freight should be 15.00, got ${prodD.rtoFreight}`);
    assert.strictEqual(Math.abs((prodE.rtoFreight || 0) - 45.00) < 0.01, true, `SKU-DYN-E RTO freight should be 45.00, got ${prodE.rtoFreight}`);
  });

  it('guarantees 100% mathematical reconciliation: sum of product shipping equals portfolio shipping', async () => {
    const data = await getCanonicalIntelligenceData({
      tenantId: testTenantId,
      startDate: '2026-08-01',
      endDate: '2026-08-31'
    });

    const products = data.pnl.liveActuals.products;
    const sumProductsFreight = Number(products.reduce((acc, p) => acc + (p.shippingFreight || 0), 0).toFixed(2));
    const portfolioShippingFreight = Number(data.overview.shippingFreight.toFixed(2));

    // August includes the debit. The September refund is outside this period.
    assert.equal(portfolioShippingFreight, 323.20);
    assert.strictEqual(Math.abs(sumProductsFreight - portfolioShippingFreight) < 0.01, true, `Sum of products shipping (${sumProductsFreight}) must equal portfolio shipping (${portfolioShippingFreight})`);
  });

  it('reduces freight on the refund posting date even when the dispatch predates the report', async () => {
    const september = await getCanonicalIntelligenceData({
      tenantId: testTenantId, startDate: '2026-09-01', endDate: '2026-09-30'
    });
    const combined = await getCanonicalIntelligenceData({
      tenantId: testTenantId, startDate: '2026-08-01', endDate: '2026-09-30'
    });
    assert.equal(september.pnl.liveActuals.portfolio.shippingFreight, -20);
    assert.equal(september.pnl.liveActuals.products.find(p => p.sku === 'SKU-DYN-D').shippingFreight, -5);
    assert.equal(september.pnl.liveActuals.products.find(p => p.sku === 'SKU-DYN-E').shippingFreight, -15);
    assert.equal(combined.pnl.liveActuals.portfolio.shippingFreight, 303.20);
  });
});

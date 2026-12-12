import express from 'express';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

const router = express.Router();

// Helper to calculate derived metrics for a single tracking row
export function calculateRowMetrics(row, settings = {}) {
  const isPrepaid = row.payment_mode === 'Prepaid';
  const delRate = (row.del_rate !== null && row.del_rate !== undefined) ? Number(row.del_rate) : (isPrepaid ? 100 : 70);
  const spentBase = Number(row.spent_base) || 0;
  const orders = Number(row.orders) || 0;
  const sourcingCost = Number(row.sourcing_cost) || 0;
  const sellingPrice = Number(row.selling_price) || 0;
  const shippingCost = Number(row.shipping_cost) || 63;

  // Settings
  const pgFeeRate = settings.pg_fee_rate !== undefined ? Number(settings.pg_fee_rate) : 0.02;
  const magicCheckoutFeeRate = settings.magic_checkout_fee_rate !== undefined ? Number(settings.magic_checkout_fee_rate) : 0.0065;
  const defaultGstSlab = settings.default_gst_slab !== undefined ? Number(settings.default_gst_slab) : 0.18;

  // Realized delivered orders
  const deliveredOrders = Math.round(orders * (delRate / 100));

  // Revenue
  const grossRev = Number((deliveredOrders * sellingPrice).toFixed(2));
  const baseRev = Number((grossRev / (1 + defaultGstSlab)).toFixed(2));
  const outputGst = Number((grossRev - baseRev).toFixed(2));

  // COGS & Shipping
  const totalCogs = Number((deliveredOrders * sourcingCost).toFixed(2));
  const totalShipping = Number((orders * shippingCost).toFixed(2));
  const itcShippingGst = Number((totalShipping * 0.18).toFixed(2));

  // Ad Spend
  const totalAdSpend = Number((spentBase * 1.18).toFixed(2));
  const itcAdGst = Number((spentBase * 0.18).toFixed(2));

  // Payment Gateway Fee (Prepaid only)
  const pgFee = isPrepaid ? Number((grossRev * pgFeeRate * 1.18).toFixed(2)) : 0;
  const itcPgGst = isPrepaid ? Number((pgFee - (grossRev * pgFeeRate)).toFixed(2)) : 0;

  // Magic Checkout Fee (all orders GMV)
  const magicCheckoutFee = Number((orders * sellingPrice * magicCheckoutFeeRate * 1.18).toFixed(2));
  const itcCheckoutGst = Number((magicCheckoutFee - (orders * sellingPrice * magicCheckoutFeeRate)).toFixed(2));

  // Total ITC & Net GST Payable
  const totalItc = Number((itcAdGst + itcShippingGst + itcPgGst + itcCheckoutGst).toFixed(2));
  const netGstPayable = Math.max(0, Number((outputGst - totalItc).toFixed(2)));

  // Expenses & Margins
  const totalExpenses = Number((totalAdSpend + totalCogs + totalShipping + pgFee + magicCheckoutFee).toFixed(2));
  const netPnl = Number((grossRev - totalExpenses).toFixed(2));
  const roi = totalExpenses > 0 ? Number(((netPnl / totalExpenses) * 100).toFixed(2)) : 0;
  const cpp = orders > 0 ? Number((spentBase / orders).toFixed(2)) : 0;

  return {
    ...row,
    del_rate: delRate,
    delivered_orders: deliveredOrders,
    gross_revenue: grossRev,
    base_revenue: baseRev,
    output_gst: outputGst,
    total_cogs: totalCogs,
    total_shipping: totalShipping,
    total_ad_spend: totalAdSpend,
    total_spent_ads: totalAdSpend,
    total_cogs: totalCogs,
    product_cost_cogs: totalCogs,
    gross_revenue: grossRev,
    remitted_revenue: grossRev,
    pg_fee: pgFee,
    razorpay_fees: pgFee,
    magic_checkout_fee: magicCheckoutFee,
    total_itc: totalItc,
    net_gst_payable: netGstPayable,
    total_expenses: totalExpenses,
    net_pnl: netPnl,
    roi,
    roi_pct: roi,
    cpp
  };
}

// GET all tracking rows (filtered by date range, product, payment mode)
router.get('/', async (req, res) => {
  try {
    const { startDate, endDate, productId, paymentMode } = req.query;

    let sql = 'SELECT * FROM tracking_rows WHERE 1=1';
    const params = [];

    if (startDate && startDate !== 'All' && startDate !== 'all' && startDate !== 'undefined' && startDate !== 'null') {
      sql += ' AND date >= ?';
      params.push(startDate);
    }
    if (endDate && endDate !== 'All' && endDate !== 'all' && endDate !== 'undefined' && endDate !== 'null') {
      sql += ' AND date <= ?';
      params.push(endDate);
    }
    if (productId && productId !== 'ALL') {
      sql += ' AND product_id = ?';
      params.push(productId);
    }
    if (paymentMode && paymentMode !== 'ALL') {
      sql += ' AND payment_mode = ?';
      params.push(paymentMode);
    }

    // Sort chronologically ascending to calculate cumulative profit
    sql += ' ORDER BY date ASC, product_name ASC, payment_mode ASC';
    const rows = await queryAllAsync(sql, params);

    // Get settings
    const settingsRows = await queryAllAsync('SELECT * FROM settings');
    const settings = {};
    for (const s of settingsRows) {
      settings[s.key] = s.value;
    }

    // Calculate metrics and chronological cumulative profit
    let runningCumulative = 0;
    const computedRows = rows.map(r => {
      const calc = calculateRowMetrics(r, settings);
      runningCumulative += calc.net_pnl;
      calc.cumulative_profit = Number(runningCumulative.toFixed(2));
      return calc;
    });

    res.json({ success: true, data: computedRows });
  } catch (err) {
    console.error('Error fetching tracking rows:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// CREATE new tracking row
router.post('/', async (req, res) => {
  try {
    const {
      date,
      product_id,
      payment_mode,
      del_rate,
      spent_base,
      orders,
      sourcing_cost,
      selling_price,
      shipping_cost,
      notes
    } = req.body;

    if (!date || !product_id || !payment_mode) {
      return res.status(400).json({ success: false, error: 'Date, product, and payment mode are required' });
    }

    const product = await queryOneAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    const productName = product ? product.name : 'Unknown Product';
    const defaultSourcing = product ? product.sourcing_cost : 100;
    const defaultPrice = product ? (payment_mode === 'COD' ? product.cod_price : product.prepaid_price) : 500;
    const defaultDelRate = product ? (payment_mode === 'COD' ? product.cod_del_rate : product.prepaid_del_rate) : 70;

    const id = `row_${date}_${product_id}_${payment_mode.toLowerCase()}_${Date.now()}`;

    await executeAsync(
      `INSERT INTO tracking_rows (id, date, product_id, product_name, payment_mode, del_rate, spent_base, orders, sourcing_cost, selling_price, shipping_cost, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        date,
        product_id,
        productName,
        payment_mode,
        del_rate !== undefined ? Number(del_rate) : defaultDelRate,
        Number(spent_base) || 0,
        Number(orders) || 0,
        sourcing_cost !== undefined ? Number(sourcing_cost) : defaultSourcing,
        selling_price !== undefined ? Number(selling_price) : defaultPrice,
        shipping_cost !== undefined ? Number(shipping_cost) : 63,
        notes || '',
        new Date().toISOString()
      ]
    );

    const created = await queryOneAsync('SELECT * FROM tracking_rows WHERE id = ?', [id]);
    res.json({ success: true, data: created });
  } catch (err) {
    console.error('Error creating tracking row:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// UPDATE single row (inline edit)
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await queryOneAsync('SELECT * FROM tracking_rows WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Row not found' });
    }

    const {
      date,
      product_id,
      product_name,
      payment_mode,
      del_rate,
      spent_base,
      orders,
      sourcing_cost,
      selling_price,
      shipping_cost,
      notes
    } = req.body;

    await executeAsync(
      `UPDATE tracking_rows 
       SET date = ?, product_id = ?, product_name = ?, payment_mode = ?, del_rate = ?, spent_base = ?, orders = ?, sourcing_cost = ?, selling_price = ?, shipping_cost = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        date ?? existing.date,
        product_id ?? existing.product_id,
        product_name ?? existing.product_name,
        payment_mode ?? existing.payment_mode,
        del_rate !== undefined ? Number(del_rate) : existing.del_rate,
        spent_base !== undefined ? Number(spent_base) : existing.spent_base,
        orders !== undefined ? Number(orders) : existing.orders,
        sourcing_cost !== undefined ? Number(sourcing_cost) : existing.sourcing_cost,
        selling_price !== undefined ? Number(selling_price) : existing.selling_price,
        shipping_cost !== undefined ? Number(shipping_cost) : existing.shipping_cost,
        notes !== undefined ? notes : existing.notes,
        new Date().toISOString(),
        id
      ]
    );

    const updated = await queryOneAsync('SELECT * FROM tracking_rows WHERE id = ?', [id]);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error updating tracking row:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// BATCH UPDATE multiple rows (e.g. paste from sheet or bulk updates)
router.put('/batch', async (req, res) => {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows)) {
      return res.status(400).json({ success: false, error: 'Rows array required' });
    }

    for (const r of rows) {
      if (r.id) {
        await executeAsync(
          `UPDATE tracking_rows 
           SET del_rate = ?, spent_base = ?, orders = ?, sourcing_cost = ?, selling_price = ?, shipping_cost = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
          [
            Number(r.del_rate) || 0,
            Number(r.spent_base) || 0,
            Number(r.orders) || 0,
            Number(r.sourcing_cost) || 0,
            Number(r.selling_price) || 0,
            Number(r.shipping_cost) || 63,
            r.notes || '',
            new Date().toISOString(),
            r.id
          ]
        );
      }
    }

    res.json({ success: true, message: `Updated ${rows.length} rows` });
  } catch (err) {
    console.error('Error batch updating tracking rows:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE row
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await executeAsync('DELETE FROM tracking_rows WHERE id = ?', [id]);
    res.json({ success: true, message: 'Row deleted' });
  } catch (err) {
    console.error('Error deleting tracking row:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

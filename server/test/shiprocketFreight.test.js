import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPostedShipmentEntries, indexPostedShipmentEntries, readShipmentCharges } from '../services/shiprocketFreight.js';

test('preserves explicit zero return freight and never substitutes the forward charge', () => {
  const shipment = { freight_charges: '60', weight_charges: '0', cod_charges: '0', gst_deducted: '10.80' };
  assert.equal(readShipmentCharges(shipment, 'RTO_DELIVERED', 'COD').rtoFreight, null);
  assert.equal(readShipmentCharges(shipment, 'RTO_DELIVERED', 'COD').totalDeductions, null);
  const freeReturn = readShipmentCharges({ ...shipment, rto_charges: 0 }, 'RTO_DELIVERED', 'COD');
  assert.equal(freeReturn.rtoFreight, 0);
  assert.equal(freeReturn.totalDeductions, 70.8);
  const billedReturn = readShipmentCharges({ ...shipment, rto_charges: 25 }, 'RTO_DELIVERED', 'COD');
  assert.equal(billedReturn.totalDeductions, 95.8);
  assert.equal(readShipmentCharges({ ...shipment, rto_charges: 25 }, 'RTO_IN_TRANSIT').rtoFreight, 25);
  assert.equal(readShipmentCharges({ cod_charges: 5, payment_method: 'Prepaid' }, 'DELIVERED').codCharges, 5);
  assert.equal(readShipmentCharges({ payment_method: 'Prepaid' }, 'DELIVERED').codCharges, 0);
  assert.equal(readShipmentCharges({ freight_charges: 60 }, 'DELIVERED').gstDeducted, null);
  assert.equal(readShipmentCharges({ freight_charges: 60 }, 'DELIVERED').codCharges, null);
});

test('applies posted parcel debits and credits once without including funding, COD settlements, or holds', () => {
  const movement = (id, description, type, amount, date = '2026-11-15') => ({
    transaction_id: id, transaction_date: date, transaction_description: description,
    transaction_type: type, awb_code: 'awb-101', amount
  });
  const debit = movement('debit', 'Weight discrepancy charge', 'DEBIT', 20);
  const entries = indexPostedShipmentEntries([
    debit, debit,
    movement('funding', 'Wallet recharge', 'CREDIT', 500),
    movement('payout', 'COD remittance', 'CREDIT', 100),
    movement('hold', 'Weight discrepancy on hold', 'DEBIT', 30),
    movement('refund', 'Weight discrepancy refund', 'CREDIT', 20, '2026-11-16'),
    movement('later', 'Freight refund', 'CREDIT', 70, '2026-12-01')
  ], '2026-11-30').get('AWB-101');
  assert.equal(entries.length, 2);
  const shipment = {
    total_deductions: 80, forward_freight: 50, rto_freight: 10, cod_charges: 0,
    weight_discrepancy: 20, gst_deducted: 0
  };
  const reconciled = applyPostedShipmentEntries(shipment, entries);
  assert.equal(reconciled.totalDeductions, 60);
  assert.equal(reconciled.baseFreight, null);
  assert.equal(reconciled.gstDeducted, null);
  assert.equal(applyPostedShipmentEntries(shipment, entries, '2026-11-16').totalDeductions, -20);
  assert.equal(applyPostedShipmentEntries({ ...shipment, total_deductions: 20 }, entries).totalDeductions, 0);
  assert.equal(applyPostedShipmentEntries({ ...shipment, total_deductions: null }, entries).totalDeductions, null);
});

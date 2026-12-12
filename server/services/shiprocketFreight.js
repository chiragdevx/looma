import { classifyShiprocketTransaction, SHIPROCKET_TRANSACTION_CATEGORY as categories } from './shiprocketClassifier.js';

export function shiprocketAmount(...values) {
  for (const value of values) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) continue;
    const amount = Number(value);
    if (Number.isFinite(amount)) return Math.round(amount * 100) / 100;
  }
  return null;
}

export function readShipmentCharges(shipment, status, paymentMode) {
  const row = shipment ?? {};
  const nested = row.charges ?? row.awb_data?.charges ?? {};
  const sourcePaymentMode = row.payment_method || row.payment_mode || paymentMode;
  const forwardFreight = shiprocketAmount(nested.freight_charges, nested.applied_weight_amount,
    row.freight_charges, row.shipping_charges, row.applied_weight_amount, row.cost);
  const rtoFreight = status === 'RTO_DELIVERED' || status === 'RTO_IN_TRANSIT'
    ? shiprocketAmount(row.rto_charges, row.rto_freight, nested.charged_weight_amount_rto, nested.applied_weight_amount_rto)
    : 0;
  const weightDiscrepancy = shiprocketAmount(row.weight_charges, row.weight_discrepancy, nested.weight_discrepancy);
  const codCharges = shiprocketAmount(row.cod_charges, nested.cod_charges)
    ?? (/^prepaid$/i.test(String(sourcePaymentMode ?? '').trim()) ? 0 : null);
  const gstDeducted = shiprocketAmount(row.gst_deducted, nested.gst_deducted);
  const components = [forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted];
  const totalDeductions = shiprocketAmount(row.total_deductions, nested.total_deductions)
    ?? (components.every(value => value !== null) ? shiprocketAmount(components.reduce((sum, value) => sum + value, 0)) : null);
  return { forwardFreight, rtoFreight, weightDiscrepancy, codCharges, gstDeducted, totalDeductions };
}

const adjustmentComponents = new Map([
  [categories.SHIPMENT_RTO, 'rtoFreight'],
  [categories.SHIPMENT_COD, 'codCharges'],
  [categories.SHIPMENT_WEIGHT_ADJUSTMENT, 'weightDiscrepancy']
]);
const excludedMovement = /\bcod[ _-]*(?:remittance|remitted|payout|settlement)\b|\b(?:hold|held|on hold|hold release|release of hold)\b/i;
const awbKey = value => String(value ?? '').trim().toUpperCase();

export function indexPostedShipmentEntries(transactions, through) {
  const byAwb = new Map();
  const transactionIds = new Set();
  for (const transaction of transactions ?? []) {
    const id = String(transaction.transaction_id ?? '').trim();
    const awb = awbKey(transaction.awb_code || transaction.awb);
    const date = String(transaction.transaction_date ?? '').slice(0, 10);
    const text = [transaction.transaction_description, transaction.category, transaction.transaction_type].filter(Boolean).join(' ').replaceAll('_', ' ');
    const amount = shiprocketAmount(transaction.amount ?? transaction.net_amount);
    if (!id || !awb || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (through && date > through)
      || amount === null || transactionIds.has(id) || excludedMovement.test(text)) continue;
    const classification = classifyShiprocketTransaction({
      type: transaction.transaction_type,
      description: transaction.transaction_description,
      category: transaction.category,
      amount: shiprocketAmount(transaction.net_amount) ?? amount,
      awb
    });
    if (!classification.isShipmentRelated || transaction.is_shipment_related === false || transaction.is_shipment_related === 0) continue;

    const credit = classification.direction === 'CREDIT';
    const component = adjustmentComponents.get(classification.category);
    if (!credit && !component) continue;
    transactionIds.add(id);
    if (!byAwb.has(awb)) byAwb.set(awb, []);
    byAwb.get(awb).push({ id, date, amountPaise: Math.round(Math.abs(amount) * 100), credit, component });
  }
  return byAwb;
}

function totalsThrough(entries, before) {
  const totals = { rtoFreight: 0, codCharges: 0, weightDiscrepancy: 0, credits: 0 };
  for (const entry of entries) {
    if (before && entry.date >= before) continue;
    totals[entry.credit ? 'credits' : entry.component] += entry.amountPaise;
  }
  return totals;
}

export function applyPostedShipmentEntries(shipment, entries = [], from) {
  const baseline = shiprocketAmount(shipment.total_deductions);
  const gst = shiprocketAmount(shipment.gst_deducted);
  const forwardFreight = shiprocketAmount(shipment.forward_freight);
  const totals = totalsThrough(entries);
  const opening = from ? totalsThrough(entries, from) : null;
  const result = { forwardFreight: from ? 0 : forwardFreight, gstDeducted: from ? 0 : gst };
  let adjustmentPaise = -(totals.credits - (opening?.credits ?? 0));
  let chargeWithoutTaxBreakdown = adjustmentPaise !== 0;
  for (const [name, column] of [
    ['rtoFreight', 'rto_freight'], ['codCharges', 'cod_charges'], ['weightDiscrepancy', 'weight_discrepancy']
  ]) {
    const value = shiprocketAmount(shipment[column]);
    const storedPaise = Math.round(Math.max(0, value ?? 0) * 100);
    const topUp = Math.max(0, totals[name] - storedPaise);
    const openingTopUp = opening ? Math.max(0, opening[name] - storedPaise) : 0;
    const difference = topUp - openingTopUp;
    adjustmentPaise += difference;
    chargeWithoutTaxBreakdown ||= difference !== 0;
    result[name] = from ? difference / 100 : totals[name] > storedPaise ? totals[name] / 100 : value;
  }
  // Statement amounts are wallet movements. Their tax component needs independent evidence.
  if (chargeWithoutTaxBreakdown) result.gstDeducted = null;
  result.totalDeductions = from ? adjustmentPaise / 100
    : baseline === null ? null : shiprocketAmount(baseline + adjustmentPaise / 100);
  result.baseFreight = result.totalDeductions == null || result.gstDeducted == null
    ? null : shiprocketAmount(result.totalDeductions - result.gstDeducted);
  return result;
}

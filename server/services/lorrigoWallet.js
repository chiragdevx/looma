const historyUrl = 'https://app.lorrigo.com/api/v2/transactions/history';
const shippingChargesUrl = 'https://app.lorrigo.com/api/v2/transactions/shipping-charges';
const invoiceCyclesUrl = 'https://app.lorrigo.com/api/v2/billing/user/cycles';
const invoiceChargeFields = {
  forwardFreight: ['fw_charge'],
  returnFreight: ['rto_charge'],
  codFees: ['cod_charge'],
  excessWeight: ['fw_excess_charge', 'rto_excess_charge'],
  zoneChanges: ['zone_change_charge'],
  qualityChecks: ['qc_charge']
};

function amountInPaise(value) {
  const text = String(value ?? '').trim();
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(Number(text) * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}

const billingDateInIndia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
});

function invoiceLineDate(value) {
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? billingDateInIndia.format(time) : null;
}

async function readInvoicePages(url, options, selectRows) {
  const records = new Map();
  url.searchParams.set('limit', '100');
  let total;
  for (let page = 1; ; page++) {
    url.searchParams.set('page', String(page));
    const response = await fetch(url, options);
    if (!response.ok) throw new Error('Lorrigo invoices could not be read.');
    const { success, data, pagination } = await response.json();
    const rows = selectRows(data);
    if (success !== true || !Array.isArray(rows) || pagination?.page !== page ||
        !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
        (total !== undefined && total !== pagination.total)) throw new Error('Incomplete Lorrigo invoice report.');
    total = pagination.total;
    for (const row of rows) {
      if (typeof row?.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(row.id) || records.has(row.id)) {
        throw new Error('Invalid or duplicate Lorrigo invoice record.');
      }
      records.set(row.id, row);
    }
    if (records.size === total) return [...records.values()];
    if (!rows.length || records.size > total || page >= pagination.totalPages) throw new Error('Incomplete Lorrigo invoice report.');
  }
}

function indexInvoiceParcels(scopedParcels, parcels) {
  for (const parcel of parcels) {
    const primary = String(parcel.awb || parcel.returnAwb || '').trim().toUpperCase();
    for (const number of [parcel.awb, parcel.returnAwb]) {
      if (!number) continue;
      const awb = String(number).trim().toUpperCase();
      const previous = scopedParcels.has(awb) ? scopedParcels.get(awb) : primary;
      scopedParcels.set(awb, previous === primary ? primary : null);
    }
  }
}

async function checkLorrigoTaxInvoiceAccess(apiKey, invoiceId) {
  if (!invoiceId) return { available: false, reason: 'matched_invoice_missing' };
  try {
    const response = await fetch(`https://app.lorrigo.com/api/v2/zoho/invoices/${encodeURIComponent(invoiceId)}/pdf`, {
      headers: { Accept: 'application/pdf', Authorization: 'Bearer ' + apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
    const result = { available: false, providerStatus: response.status };
    if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/pdf') {
      await response.body?.cancel();
      return { ...result, reason: response.ok ? 'unexpected_content' : 'request_denied' };
    }

    const reader = response.body.getReader();
    const signature = '%PDF-';
    let inspected = 0;
    try {
      while (inspected < signature.length) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const byte of value) {
          if (byte !== signature.charCodeAt(inspected)) return { ...result, reason: 'unexpected_content' };
          if (++inspected === signature.length) return { ...result, available: true };
        }
      }
      return { ...result, reason: 'unexpected_content' };
    } finally {
      await reader.cancel().catch(() => {});
    }
  } catch {
    return { available: false, reason: 'request_failed' };
  }
}

export async function readLorrigoInvoicedParcels({
  apiKey, parcels, cleanStart, cleanEnd, findHistoricalParcels,
  includeParcelKeys = false, includeBreakdown = false, checkTaxInvoice = false
}) {
  if (!cleanStart || !cleanEnd || (!parcels.length && !findHistoricalParcels)) return null;
  const scopedParcels = new Map();
  indexInvoiceParcels(scopedParcels, parcels);

  const options = {
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey },
    redirect: 'error',
    signal: AbortSignal.timeout(25000)
  };
  const url = new URL(invoiceCyclesUrl);
  const cycles = await readInvoicePages(url, options, data => data);
  const issuedRows = [];
  // The provider's cycle date range can end before its shipment billing dates.
  const publishedCycles = cycles.filter(row => row.is_published === true);
  const requestsPerBatch = 4;
  for (let start = 0; start < publishedCycles.length; start += requestsPerBatch) {
    const batch = publishedCycles.slice(start, start + requestsPerBatch);
    const results = await Promise.all(batch.map(cycle => {
      const details = new URL(`${invoiceCyclesUrl}/${encodeURIComponent(cycle.id)}/details`);
      return readInvoicePages(details, options, data => data?.billings);
    }));
    for (const [index, rows] of results.entries()) {
      for (const row of rows) {
        const awb = String(row.awb ?? '').trim().toUpperCase();
        const date = invoiceLineDate(row.billing_date);
        if (!date && scopedParcels.get(awb)) throw new Error('Missing Lorrigo invoice line date.');
        if (date && date >= cleanStart && date <= cleanEnd) issuedRows.push({ awb, row, cycleId: batch[index].id });
      }
    }
  }
  let historicalLookupComplete = true;
  if (findHistoricalParcels) {
    const unknownAwbs = [...new Set(issuedRows.map(entry => entry.awb)
      .filter(awb => /^[A-Z0-9_-]{1,64}$/.test(awb) && !scopedParcels.has(awb)))];
    if (unknownAwbs.length) {
      try {
        indexInvoiceParcels(scopedParcels, await findHistoricalParcels(unknownAwbs));
      } catch {
        historicalLookupComplete = false;
      }
    }
  }

  const matchedParcels = new Set();
  const usedRows = new Set();
  const matchedCycles = new Set();
  const categories = Object.keys(invoiceChargeFields);
  const categoryTotals = Object.fromEntries(categories.map(category => [category, 0]));
  let reconciledLines = 0;
  let billedPaise = 0;
  for (const { awb, row, cycleId } of issuedRows) {
    const parcel = scopedParcels.get(awb);
    if (!parcel) continue;
    const amount = amountInPaise(row.billing_amount);
    if (row.billing_cycle_id !== cycleId || amount == null || usedRows.has(row.id)) {
      throw new Error('Lorrigo invoice line could not be reconciled.');
    }
    billedPaise += amount;
    if (!Number.isSafeInteger(billedPaise)) throw new Error('Lorrigo invoice subtotal exceeds supported precision.');
    usedRows.add(row.id);
    matchedParcels.add(parcel);
    if (checkTaxInvoice) matchedCycles.add(cycleId);
    if (includeBreakdown) {
      const components = categories.map(category => {
        const amounts = invoiceChargeFields[category].map(field => amountInPaise(row[field]));
        return amounts.every(Number.isSafeInteger) ? amounts.reduce((sum, value) => sum + value, 0) : null;
      });
      if (components.every(Number.isSafeInteger) && components.reduce((sum, value) => sum + value, 0) === amount) {
        for (const [index, category] of categories.entries()) {
          categoryTotals[category] += components[index];
          if (!Number.isSafeInteger(categoryTotals[category])) throw new Error('Lorrigo invoice component exceeds supported precision.');
        }
        reconciledLines++;
      }
    }
  }
  const taxInvoiceId = checkTaxInvoice ? cycles.find(cycle =>
    matchedCycles.has(cycle.id) && typeof cycle.zoho_invoice_id === 'string' && /^\d{1,40}$/.test(cycle.zoho_invoice_id)
  )?.zoho_invoice_id : null;
  return {
    amount: matchedParcels.size ? billedPaise / 100 : null,
    matched: matchedParcels.size,
    parcels: new Set([...scopedParcels.values()].filter(Boolean)).size,
    ...(includeParcelKeys && { billedParcelKeys: [...matchedParcels] }),
    ...(checkTaxInvoice && { taxInvoiceAccess: await checkLorrigoTaxInvoiceAccess(apiKey, taxInvoiceId) }),
    ...(includeBreakdown && {
      breakdown: reconciledLines ? {
        lines: reconciledLines,
        invoicedLines: usedRows.size,
        amounts: Object.fromEntries(categories.map(category => [category, categoryTotals[category] / 100]))
      } : null
    }),
    ...(findHistoricalParcels && { historicalLookupComplete })
  };
}

function postedBalanceChange(entry) {
  if (entry.status !== 'COMPLETED') return null;
  if (entry.currency !== 'INR') throw new Error('Unsupported wallet currency.');
  const amount = amountInPaise(entry.amount);
  if (amount == null) throw new Error('Invalid wallet amount.');
  const before = amountInPaise(entry.before_balance);
  const after = amountInPaise(entry.after_balance);
  if (before != null && after != null) {
    const change = after - before;
    if (change === 0) return null;
    if (!Number.isSafeInteger(change) || Math.abs(change) !== Math.abs(amount)) throw new Error('Wallet amount does not match the posted balance change.');
    return change;
  }
  if (entry.type === 'DEBIT') return -Math.abs(amount);
  if (entry.type === 'CREDIT') return Math.abs(amount);
  return null;
}

export async function readLorrigoShippingCharges({ apiKey, parcels, cleanStart, cleanEnd, includeHistoricalSamples = false }) {
  const tracked = new Set(parcels.filter(parcel => parcel.awb && parcel.status !== 'CANCELLED').map(parcel => String(parcel.awb)));
  if (!tracked.size) return null;
  const delivered = new Set(parcels.filter(parcel => parcel.awb && parcel.status === 'DELIVERED').map(parcel => String(parcel.awb)));
  const url = new URL(shippingChargesUrl);
  if (cleanStart) url.searchParams.set('startDate', cleanStart);
  if (cleanEnd) url.searchParams.set('endDate', cleanEnd);
  url.searchParams.set('limit', '100');
  const signal = AbortSignal.timeout(25000);
  const seen = new Set();
  let listed = 0;
  let matched = 0;
  let holdKnown = 0;
  let freightPaise = 0;
  let holdPaise = 0;
  let forwardPaise = 0;
  let returnPaise = 0;
  let forwardMatches = 0;
  let returnMatches = 0;
  let deliveredFreightPaise = 0;
  let deliveredMatches = 0;
  const historicalSamples = new Map();
  let total;

  for (let page = 1; ; page++) {
    url.searchParams.set('page', String(page));
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey },
      redirect: 'error', signal
    });
    if (!response.ok) throw new Error('Lorrigo Shipping Charges could not be read.');
    const { data, pagination, success } = await response.json();
    if (success !== true || !Array.isArray(data) || pagination?.page !== page ||
        !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
        (total !== undefined && total !== pagination.total)) throw new Error('Incomplete Lorrigo Shipping Charges report.');
    total = pagination.total;
    listed += data.length;
    for (const row of data) {
      const awb = String(row.awb ?? '');
      if (!tracked.has(awb)) continue;
      if (seen.has(awb)) throw new Error('Duplicate AWB in Lorrigo Shipping Charges.');
      seen.add(awb);
      const freight = amountInPaise(row.total_freight_charges);
      if (!Number.isSafeInteger(freight)) continue;
      matched++;
      freightPaise += freight;
      const forward = amountInPaise(row.fw_charge);
      if (forward != null) {
        forwardMatches++;
        forwardPaise += forward;
      }
      const reverse = amountInPaise(row.rto_charge);
      if (reverse != null) {
        returnMatches++;
        returnPaise += reverse;
      }
      if (delivered.has(awb)) {
        deliveredMatches++;
        deliveredFreightPaise += freight;
      }
      const hold = amountInPaise(row.on_hold_amount);
      if (includeHistoricalSamples && hold === 0 && freight >= 0) {
        historicalSamples.set(awb.toUpperCase(), { freight: freight / 100 });
      }
      if (Number.isSafeInteger(hold)) {
        holdKnown++;
        holdPaise += hold;
      }
    }
    if (listed === total) break;
    if (!data.length || listed > total || page >= pagination.totalPages) throw new Error('Incomplete Lorrigo Shipping Charges report.');
  }
  return matched ? {
    freight: freightPaise / 100,
    onHold: holdKnown === matched ? holdPaise / 100 : null,
    forwardFreight: forwardMatches > 0 ? forwardPaise / 100 : null,
    rtoFreight: returnMatches > 0 ? returnPaise / 100 : null,
    avgFreightPerDelivered: delivered.size > 0 && deliveredMatches === delivered.size
      ? Math.round(deliveredFreightPaise / delivered.size) / 100
      : null,
    deliveredMatched: deliveredMatches,
    matched,
    parcels: tracked.size,
    ...(includeHistoricalSamples ? { historicalSamples } : {})
  } : null;
}

// Wallet movements for selected parcels, independent of order status.
// This is the change in wallet balance, distinct from invoice settlement.
export async function readLorrigoWallet({ apiKey, parcels, cleanStart, cleanEnd, includeEvidence = false }) {
  const awbs = new Set(parcels.flatMap(p => [p.awb, p.returnAwb]).filter(Boolean).map(String));
  const totals = { debit: 0, credit: 0, movements: 0, otherMovements: 0 };
  const categories = new Map();
  const fields = new Set();
  const scopedParcels = new Map();
  const postedParcelKeys = new Set();
  if (includeEvidence) indexInvoiceParcels(scopedParcels, parcels);
  if (!awbs.size) return { ...totals, netDeducted: 0 };
  const url = new URL(historyUrl);
  const start = cleanStart && new Date(cleanStart + 'T00:00:00.000+05:30').toISOString();
  const end = cleanEnd && new Date(cleanEnd + 'T23:59:59.999+05:30').toISOString();
  if (start) url.searchParams.set('startDate', start);
  if (end) url.searchParams.set('endDate', end);
  url.searchParams.set('limit', '100');
  const seen = new Set();
  const signal = AbortSignal.timeout(25000);
  let total;
  for (let page = 1; ; page++) {
    url.searchParams.set('page', String(page));
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey },
      redirect: 'error', signal
    });
    if (!response.ok) throw new Error('Lorrigo wallet history could not be read.');
    const { transactions, pagination } = await response.json();
    if (!Array.isArray(transactions) || pagination?.page !== page ||
        !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
        (total !== undefined && total !== pagination.total)) throw new Error('Incomplete Lorrigo wallet history.');
    total = pagination.total;
    for (const entry of transactions) {
      if (!entry.id || seen.has(entry.id)) throw new Error('Lorrigo wallet history changed during paging.');
      seen.add(entry.id);
      if (!entry.awb || !awbs.has(String(entry.awb))) continue;
      const date = new Date(entry.created_at);
      if (!entry.created_at || !Number.isFinite(date.getTime())) throw new Error('Invalid wallet date.');
      const stamp = date.toISOString();
      if ((start && stamp < start) || (end && stamp > end)) continue;
      const change = postedBalanceChange(entry);
      if (includeEvidence) {
        for (const field of Object.keys(entry)) if (/^[a-z_]{1,48}$/i.test(field)) fields.add(field);
        const codes = {};
        for (const field of ['type', 'transaction_type', 'transactionType', 'charge_type', 'category',
          'reference_type', 'referenceType', 'entity_type', 'source_type', 'wallet_type', 'status',
          'purpose', 'entry_type', 'sub_type', 'subType']) {
          const code = typeof entry[field] === 'string' ? entry[field].trim().toUpperCase() : '';
          if (/^[A-Z][A-Z0-9_-]{0,47}$/.test(code)) codes[field] = code;
        }
        const label = JSON.stringify(codes);
        const group = categories.get(label) ?? { codes, count: 0, debit: 0, credit: 0, noPostedChange: 0 };
        group.count++;
        if (change < 0) group.debit += -change;
        else if (change > 0) group.credit += change;
        else group.noPostedChange++;
        categories.set(label, group);
        const parcelKey = scopedParcels.get(String(entry.awb).trim().toUpperCase());
        if (parcelKey && change != null) postedParcelKeys.add(parcelKey);
      }
      if (change == null) {
        totals.otherMovements++;
        continue;
      }
      const side = change < 0 ? 'debit' : 'credit';
      totals[side] += Math.abs(change);
      if (!Number.isSafeInteger(totals[side])) throw new Error('Wallet total exceeds supported precision.');
      totals.movements++;
    }
    if (seen.size === total) break;
    if (seen.size > total || !transactions.length || page >= pagination.totalPages) throw new Error('Incomplete Lorrigo wallet history.');
  }
  return {
    ...totals, debit: totals.debit / 100, credit: totals.credit / 100, netDeducted: (totals.debit - totals.credit) / 100,
    ...(includeEvidence && {
      postedParcelKeys: [...postedParcelKeys],
      evidence: {
        fields: [...fields].sort(),
        categories: [...categories.values()].map(group => ({
          ...group, debit: group.debit / 100, credit: group.credit / 100
        }))
      }
    })
  };
}

export async function readLorrigoCreditNoteEvidence({ apiKey, cleanStart, cleanEnd }) {
  if (!cleanStart || !cleanEnd) return { available: false };
  const options = {
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + apiKey },
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  };
  const cyclesUrl = new URL(invoiceCyclesUrl);
  cyclesUrl.searchParams.set('from', cleanStart);
  cyclesUrl.searchParams.set('to', cleanEnd);
  const cycles = await readInvoicePages(cyclesUrl, options, data => data);
  const owners = [...new Set(cycles.map(cycle => cycle.user_id)
    .filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)))];
  if (owners.length !== 1) return { available: false, reason: 'account_evidence_missing' };

  const response = await fetch(`https://app.lorrigo.com/api/v2/zoho/credit-notes/${encodeURIComponent(owners[0])}`, options);
  if (!response.ok) return { available: false, providerStatus: response.status };
  const payload = await response.json();
  const keys = value => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.keys(value).filter(key => /^[a-z_]{1,48}$/i.test(key)).sort()
    : [];
  const data = payload?.data ?? payload;
  const arrays = Array.isArray(data) ? [['data', data]] : Object.entries(data ?? {})
    .filter(([field, rows]) => /^[a-z_]{1,48}$/i.test(field) && Array.isArray(rows));
  const notes = Array.isArray(data) ? data : data?.creditNotes;
  return {
    available: true, providerStatus: response.status,
    fields: keys(data),
    lists: arrays.map(([field, rows]) => ({ field, count: rows.length, firstRowFields: keys(rows[0]) })),
    notes: Array.isArray(notes) ? notes.filter(note => note && typeof note === 'object').map(note => {
      const enumValue = value => typeof value === 'string' && /^[a-z0-9_-]{1,40}$/i.test(value.trim())
        ? value.trim().toUpperCase() : null;
      const approvedDate = invoiceLineDate(note.approved_at);
      const vendorCreatedDate = invoiceLineDate(note.zoho_created_at);
      const references = Array.isArray(note.applied_to_invoices) ? note.applied_to_invoices : [];
      return {
        status: enumValue(note.status), noteType: enumValue(note.type_of_note),
        approvedInPeriod: approvedDate ? approvedDate >= cleanStart && approvedDate <= cleanEnd : null,
        vendorCreatedInPeriod: vendorCreatedDate ? vendorCreatedDate >= cleanStart && vendorCreatedDate <= cleanEnd : null,
        hasReferenceNumber: typeof note.reference_number === 'string' && Boolean(note.reference_number.trim()),
        appliedInvoices: references.length, appliedInvoiceFields: keys(references[0])
      };
    }) : null
  };
}

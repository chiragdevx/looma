import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { classifyShiprocketShipmentStatus } from '../services/shiprocketClassifier.js';
import { getShiprocketNewOrders } from '../services/shiprocketDirectService.js';

const normalizeOrderKey = (id) => String(id || '').trim().replace(/^#/, '');

async function auditBreakdown() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Fetch live NEW orders via getShiprocketNewOrders
  const liveNewResult = await getShiprocketNewOrders({
    tenantId,
    startDate: '2026-07-29',
    endDate: '2026-08-27'
  });

  console.log(`Live Scoped NEW Orders fetched: ${liveNewResult.orders.length}`);

  // Fetch all ledger rows for tenant
  const ledgerRows = await queryAllAsync(`
    SELECT order_id, channel_order_id, status, raw_status, channel_id, pickup_location, awb_code
    FROM shiprocket_ledger
    WHERE tenant_id = $1
  `, [tenantId]);

  const inScopeLedger = ledgerRows.filter(r => matchesLogisticsScope(r, scope));
  const ledgerByOrderKey = new Map();
  for (const r of inScopeLedger) {
    const k1 = normalizeOrderKey(r.channel_order_id);
    const k2 = normalizeOrderKey(r.order_id);
    for (const k of [k1, k2].filter(Boolean)) {
      if (!ledgerByOrderKey.has(k)) ledgerByOrderKey.set(k, []);
      ledgerByOrderKey.get(k).push(r);
    }
  }

  const breakdown = {
    classifiedAsNew: [],
    classifiedAsTransit: [],
    classifiedAsOther: []
  };

  for (const o of liveNewResult.orders) {
    const k = normalizeOrderKey(o.channelOrderId);
    const srRows = ledgerByOrderKey.get(k) || [];

    const realSrRows = srRows.filter(r => {
      const awb = String(r.awb_code || '');
      return !awb.startsWith('AWB-') && !awb.startsWith('PENDING_') && !awb.startsWith('SR_');
    });
    const candidateRows = realSrRows.length > 0 ? realSrRows : srRows;

    let orderStatus = 'NEW';
    if (candidateRows.length > 0) {
      const buckets = candidateRows.map(r => classifyShiprocketShipmentStatus(r.status, r.raw_status, r.status_code, r.awb_code));
      if (buckets.includes('DELIVERED')) orderStatus = 'DELIVERED';
      else if (buckets.includes('FINAL_RTO')) orderStatus = 'FINAL_RTO';
      else if (buckets.includes('ACTIVE_RTO')) orderStatus = 'ACTIVE_RTO';
      else if (buckets.includes('ACTIVE_NDR')) orderStatus = 'ACTIVE_NDR';
      else if (buckets.includes('IN_TRANSIT')) orderStatus = 'IN_TRANSIT';
      else if (buckets.includes('EXCEPTION')) orderStatus = 'EXCEPTION';
      else if (buckets.includes('CANCELLED')) orderStatus = 'CANCELLED';
      else orderStatus = 'NEW';
    }

    if (orderStatus === 'NEW') {
      breakdown.classifiedAsNew.push({ k, srRowsCount: srRows.length, candidateCount: candidateRows.length });
    } else if (orderStatus === 'IN_TRANSIT') {
      breakdown.classifiedAsTransit.push({
        k,
        srRows: srRows.map(r => ({ status: r.status, raw_status: r.raw_status, awb: r.awb_code }))
      });
    } else {
      breakdown.classifiedAsOther.push({ k, orderStatus, srRows });
    }
  }

  console.log(`\nClassified as NEW (Unfulfilled): ${breakdown.classifiedAsNew.length}`);
  console.log(`Classified as IN_TRANSIT: ${breakdown.classifiedAsTransit.length}`);
  console.log(`Classified as OTHER: ${breakdown.classifiedAsOther.length}`);

  if (breakdown.classifiedAsTransit.length > 0) {
    console.log('\nSample orders classified as IN_TRANSIT:', JSON.stringify(breakdown.classifiedAsTransit.slice(0, 5), null, 2));
  }

  process.exit(0);
}

auditBreakdown().catch(console.error);

import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';
import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

async function analyzeNdrForPreset(preset) {
  const isPostgres = !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');
  const dateRange = resolveCanonicalDateRange({ preset });

  console.log(`\n======================================================`);
  console.log(`PRESET: ${preset} | Range: ${dateRange.startDate} to ${dateRange.endDate}`);
  console.log(`Scope: channels=[${scope.channels?.map(c => c.channelId).join(',')}], pickups=${JSON.stringify(scope.pickupLocations || 'ALL')}`);

  let querySql = '';
  let params = [tenantId];
  if (preset === 'maximum' || preset === 'all') {
    querySql = `SELECT * FROM shiprocket_ledger WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji')`;
  } else {
    params.push(dateRange.startDate, dateRange.endDate);
    querySql = `SELECT * FROM shiprocket_ledger WHERE (tenant_id = $1 OR tenant_id IS NULL OR tenant_id = 'default' OR tenant_id = 'buddhaji') AND order_date >= $2 AND order_date <= $3`;
  }

  const allRows = await queryAllAsync(querySql, params);
  console.log(`Total DB rows in date range: ${allRows.length}`);

  const scopedRows = allRows.filter(r => matchesLogisticsScope(r, scope));
  const outOfScopeRows = allRows.filter(r => !matchesLogisticsScope(r, scope));
  console.log(`Scoped rows: ${scopedRows.length} | Out of scope: ${outOfScopeRows.length}`);

  // Deduplicate by distinct shipment grain (or distinct order_id / awb_code)
  // Let's inspect distinct counts
  const distinctAwbs = new Set(scopedRows.map(r => r.awb_code).filter(Boolean));
  const distinctShipments = new Set(scopedRows.map(r => r.shipment_id || r.awb_code).filter(Boolean));
  const distinctOrders = new Set(scopedRows.map(r => r.order_id).filter(Boolean));
  console.log(`Distinct AWBs: ${distinctAwbs.size} | Distinct Shipments: ${distinctShipments.size} | Distinct Orders: ${distinctOrders.size}`);

  // 1. Failed-attempt denominator: distinct shipments with had_ndr = true (or first_ndr_at is present)
  const failedAttemptRows = scopedRows.filter(r => r.had_ndr === true || r.had_ndr === 1 || r.had_ndr === 't' || r.had_ndr === 'true');
  const failedAttemptShipmentSet = new Set(failedAttemptRows.map(r => r.shipment_id || r.awb_code));

  // 2. Current-NDR-only shipments: status is ACTIVE_NDR or raw_status in (12, 21 undelivered) but had_ndr may not be set yet
  const currentNdrRows = scopedRows.filter(r => {
    const bucket = classifyShiprocketShipmentStatus(r.status, r.raw_status);
    return bucket === CANONICAL_SHIPMENT_STATUS.ACTIVE_NDR || String(r.status || '').toUpperCase().includes('NDR');
  });
  const currentNdrShipmentSet = new Set(currentNdrRows.map(r => r.shipment_id || r.awb_code));

  // 3. NDR Shipments Total Set (A + B)
  const ndrTotalShipmentSet = new Set([...failedAttemptShipmentSet, ...currentNdrShipmentSet]);

  // 4. NDR Shipments Delivered (Recovered): from failedAttemptShipmentSet that reached Delivered
  const deliveredRows = failedAttemptRows.filter(r => {
    const outcome = String(r.eventual_outcome || '').trim().toUpperCase();
    if (outcome === 'DELIVERED') return true;
    const bucket = classifyShiprocketShipmentStatus(r.status, r.raw_status);
    return bucket === CANONICAL_SHIPMENT_STATUS.DELIVERED;
  });
  const deliveredShipmentSet = new Set(deliveredRows.map(r => r.shipment_id || r.awb_code));

  // 5. Final RTO from NDR:
  const rtoRows = failedAttemptRows.filter(r => {
    const outcome = String(r.eventual_outcome || '').trim().toUpperCase();
    if (outcome === 'FINAL_RTO' || outcome === 'FAILED_RTO') return true;
    const bucket = classifyShiprocketShipmentStatus(r.status, r.raw_status);
    return bucket === CANONICAL_SHIPMENT_STATUS.FINAL_RTO;
  });
  const rtoShipmentSet = new Set(rtoRows.map(r => r.shipment_id || r.awb_code));

  // 6. Open / Unresolved:
  const openShipmentSet = new Set(
    [...ndrTotalShipmentSet].filter(s => !deliveredShipmentSet.has(s) && !rtoShipmentSet.has(s))
  );

  // Math
  const failedDenominator = failedAttemptShipmentSet.size;
  const recoveredCount = deliveredShipmentSet.size;
  const rtoCount = rtoShipmentSet.size;
  const openCount = openShipmentSet.size;
  const totalNdrCount = ndrTotalShipmentSet.size;

  const shiprocketDeliveredPct = failedDenominator > 0 ? Number(((recoveredCount / failedDenominator) * 100).toFixed(1)) : null;
  const oldLoomaResolvedPct = (recoveredCount + rtoCount) > 0 ? Number(((recoveredCount / (recoveredCount + rtoCount)) * 100).toFixed(1)) : null;

  console.log(`NDR Shipments Total (A + B): ${totalNdrCount}`);
  console.log(`  - via Failed Attempt History (had_ndr=true): ${failedDenominator}`);
  console.log(`  - via Current NDR only: ${currentNdrShipmentSet.size}`);
  console.log(`NDR Shipments Delivered (Recovered): ${recoveredCount}`);
  console.log(`NDR RTO Cases: ${rtoCount}`);
  console.log(`NDR Open Cases: ${openCount}`);
  console.log(`------------------------------------------------------`);
  console.log(`>>> SHIPROCKET-EQUIVALENT DELIVERED %: ${recoveredCount} / ${failedDenominator} = ${shiprocketDeliveredPct}% <<<`);
  console.log(`>>> OLD LOOMA RECOVERY %: ${recoveredCount} / (${recoveredCount} + ${rtoCount}) = ${oldLoomaResolvedPct}% <<<`);
}

async function main() {
  for (const p of ['last_7d', 'last_30d', 'this_month', 'maximum']) {
    await analyzeNdrForPreset(p);
  }
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });

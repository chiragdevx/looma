import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { resolveCanonicalDateRange } from '../utils/dateResolver.js';

function classifyShiprocketCode(status, rawStatus, statusCode, awbCode = '') {
  const st = String(status || '').trim().toUpperCase();
  const raw = String(rawStatus || '').trim().toUpperCase();
  const awb = String(awbCode || '').trim().toUpperCase();
  const code = !isNaN(Number(statusCode)) ? Number(statusCode) : (!isNaN(Number(rawStatus)) ? Number(rawStatus) : null);

  const isPlaceholderAwb = !awb || awb === 'NONE' || awb === 'N/A' || awb.startsWith('PENDING_') || awb.startsWith('AWB-') || awb.startsWith('SR_');

  // 1. CANCELLED (Codes 10, 16, 22)
  if (
    [10, 16, 22].includes(code) ||
    raw.includes('CANCEL') ||
    st.includes('CANCEL')
  ) {
    return 'CANCELLED';
  }

  // 2. DELIVERED (Code 7)
  if (
    (code === 7 || st === 'DELIVERED' || raw === 'DELIVERED') &&
    !raw.includes('RTO') && !st.includes('RTO')
  ) {
    return 'DELIVERED';
  }

  // 3. RTO (Codes 13, 14, 17, 18, 40)
  if (
    [13, 14, 17, 18, 40].includes(code) ||
    raw.includes('RTO') || st.includes('RTO') ||
    raw.includes('RETURN') || st.includes('RETURN')
  ) {
    return 'RTO';
  }

  // 4. NDR (Codes 12, 21)
  if (
    [12, 21].includes(code) ||
    raw.includes('UNDELIVERED') || raw === 'NDR' || st === 'NDR' || st === 'ACTIVE_NDR'
  ) {
    return 'NDR';
  }

  // 5. UNFULFILLED / NEW (Code 1 or no AWB)
  if (
    (code === 1 || raw === 'NEW' || st === 'NEW' || raw === 'UNASSIGNED' || st === 'UNASSIGNED') ||
    (isPlaceholderAwb && (code === 11 || st === 'AWAITING_DISPATCH'))
  ) {
    return 'UNFULFILLED';
  }

  // 6. PICKUP_PENDING (Codes 3, 4, 5, 8, 9, 11, 24)
  if (
    [2, 3, 4, 5, 8, 9, 11, 24, 25].includes(code) ||
    st.includes('PICKUP') || raw.includes('PICKUP') ||
    st.includes('MANIFEST') || raw.includes('MANIFEST') ||
    st === 'AWAITING_DISPATCH' || raw === 'AWAITING_DISPATCH'
  ) {
    return 'PICKUP_PENDING';
  }

  // 7. IN_TRANSIT (Codes 6, 15, 19, 20, 36, 38, 39, 41, 42, 46, 76)
  // Code 15 (Exception in transit) is sorted into IN_TRANSIT per user mandate
  return 'IN_TRANSIT';
}

async function testCanonicalPipelineAudit() {
  const { cleanStart, cleanEnd } = resolveCanonicalDateRange({ preset: 'last30d' });
  console.log(`Testing Canonical Pipeline for Last 30 Days: ${cleanStart} to ${cleanEnd}`);

  const scope = await getLogisticsScope('buddhaji', 'shiprocket');
  const rawRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger 
    WHERE tenant_id = 'buddhaji' 
      AND order_date >= ? AND order_date <= ?
    ORDER BY order_date DESC
  `, [cleanStart, cleanEnd]);

  const scopedRows = rawRows.filter(r => matchesLogisticsScope(r, scope));

  const counts = {
    UNFULFILLED: 0,
    PICKUP_PENDING: 0,
    IN_TRANSIT: 0,
    NDR: 0,
    DELIVERED: 0,
    RTO: 0,
    CANCELLED: 0
  };

  for (const r of scopedRows) {
    const bucket = classifyShiprocketCode(r.status, r.raw_status, r.status_code, r.awb_code);
    counts[bucket] = (counts[bucket] || 0) + 1;
  }

  console.log('\n=== Pipeline Counts with Corrected Canonical Classification ===');
  console.table(counts);

  const displayedTotal = counts.UNFULFILLED + counts.PICKUP_PENDING + counts.IN_TRANSIT + counts.NDR + counts.DELIVERED + counts.RTO;
  console.log(`\nDisplayed Fulfillment Pipeline Total: ${displayedTotal}`);
  console.log(`Cancelled / Excluded: ${counts.CANCELLED}`);
  console.log(`All Records: ${displayedTotal + counts.CANCELLED}`);
}

testCanonicalPipelineAudit().catch(console.error);

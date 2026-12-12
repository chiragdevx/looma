import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';

async function testCorrectedMapping() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  const allRows = await queryAllAsync(`
    SELECT * FROM shiprocket_ledger
    WHERE (tenant_id = $1 OR tenant_id IS NULL)
  `, [tenantId]);

  console.log('================================================================');
  console.log('CORRECTED SHIPROCKET PROVIDER DASHBOARD STATUS CLASSIFIER TEST');
  console.log('================================================================\n');

  // Let's test on the range May 29 – Aug 27 and May 29 – Aug 26
  const ranges = [
    { name: 'May 29 – Aug 27', start: '2026-05-29', end: '2026-08-27' },
    { name: 'May 29 – Aug 26', start: '2026-05-29', end: '2026-08-26' },
    { name: 'May 30 – Aug 27', start: '2026-05-30', end: '2026-08-27' }
  ];

  for (const rng of ranges) {
    const scopedRows = allRows.filter(r => {
      const d = (r.order_date || '').slice(0, 10);
      return d >= rng.start && d <= rng.end && matchesLogisticsScope(r, scope);
    });

    console.log(`\n------------------ Range: ${rng.name} (Total In-Scope Rows: ${scopedRows.length}) ------------------`);

    // Separate New / Unassigned and Cancelled
    const newOrders = scopedRows.filter(r => {
      const raw = String(r.raw_status || '').trim().toUpperCase();
      return raw === 'NEW' || raw === 'UNASSIGNED';
    });

    const cancelledOrders = scopedRows.filter(r => {
      const raw = String(r.raw_status || '').trim().toUpperCase();
      return raw === 'CANCELED' || raw === 'CANCELLED';
    });

    // Assigned shipments (has courier assigned or active courier lifecycle)
    const assignedShipments = scopedRows.filter(r => {
      const raw = String(r.raw_status || '').trim().toUpperCase();
      const isNew = raw === 'NEW' || raw === 'UNASSIGNED';
      const isCanceled = raw === 'CANCELED' || raw === 'CANCELLED';
      return !isNew && !isCanceled;
    });

    console.log(`  New / Unassigned Pre-Dispatch Orders: ${newOrders.length}`);
    console.log(`  Cancelled Pre-Dispatch Orders: ${cancelledOrders.length}`);
    console.log(`  Assigned Courier Shipments: ${assignedShipments.length}`);

    // Operational Status Buckets for Assigned Shipments
    const buckets = {
      readyToShip: 0,
      pickupPending: 0,
      inTransit: 0,
      delivered: 0,
      ndr: 0,
      rto: 0,
      otherStatus: 0,
      unmapped: 0
    };

    const statusDetail = [];

    for (const r of assignedShipments) {
      const raw = String(r.raw_status || '').trim().toUpperCase();
      const st = String(r.status || '').trim().toUpperCase();
      let bucket = 'UNKNOWN';

      // 1. Delivered
      if (raw === '7' || raw === 'DELIVERED' || st === 'DELIVERED') {
        bucket = 'DELIVERED';
        buckets.delivered++;
      }
      // 2. RTO (Terminal Return + Active In-Flight Return Legs)
      else if (raw === '10' || raw === '17' || raw === '18' || raw.includes('RTO') || st.includes('RTO') || raw.includes('RETURN')) {
        bucket = 'RTO';
        buckets.rto++;
      }
      // 3. NDR / Undelivered (Active Forward Reattempt)
      else if (raw === '21' || raw === '12' || raw.includes('UNDELIVERED') || raw.includes('NDR') || st.includes('NDR')) {
        bucket = 'NDR';
        buckets.ndr++;
      }
      // 4. Other Status / Exception (Lost, Damaged, Destroyed, Disposed, On Hold)
      else if (['13', '14', '15'].includes(raw) || raw.includes('LOST') || raw.includes('DAMAGE') || raw.includes('DESTROY') || st.includes('EXCEPTION') || raw.includes('EXCEPTION')) {
        bucket = 'OTHER_STATUS';
        buckets.otherStatus++;
      }
      // 5. In Transit (Active Forward Movement, Hub, OFD, Reattempts)
      else if (['6', '9', '19', '20', '36', '38', '39', '42', '46', '43', 'SELF FULFILLED'].includes(raw) ||
               raw.includes('TRANSIT') || st.includes('TRANSIT') ||
               raw.includes('SHIPPED') || st.includes('SHIPPED') ||
               raw.includes('OFD') || raw.includes('OUT FOR DELIVERY')) {
        bucket = 'IN_TRANSIT';
        buckets.inTransit++;
      }
      // 6. Pickup Pending (Pre-dispatch courier assigned: Scheduled, Queued, Manifest Generated)
      else if (['8', '11', '24', '41'].includes(raw) || raw.includes('PICKUP') || raw.includes('MANIFEST')) {
        bucket = 'PICKUP_PENDING';
        buckets.pickupPending++;
      }
      // 7. Ready To Ship (0)
      else if (raw === 'READY_TO_SHIP' || st === 'READY_TO_SHIP') {
        bucket = 'READY_TO_SHIP';
        buckets.readyToShip++;
      } else {
        bucket = 'UNMAPPED';
        buckets.unmapped++;
        console.log('UNMAPPED ROW:', { order_id: r.order_id, raw_status: r.raw_status, status: r.status, awb: r.awb_code });
      }

      statusDetail.push({ order_id: r.order_id, awb: r.awb_code, raw, st, bucket });
    }

    console.log(`\n  Operational Breakdown:`);
    console.log(`    Ready To Ship:   ${buckets.readyToShip}`);
    console.log(`    Pickup Pending:  ${buckets.pickupPending}`);
    console.log(`    In Transit:      ${buckets.inTransit}`);
    console.log(`    Delivered:       ${buckets.delivered}`);
    console.log(`    NDR:             ${buckets.ndr}`);
    console.log(`    RTO:             ${buckets.rto}`);
    console.log(`    Other Status:    ${buckets.otherStatus}`);
    console.log(`    Unmapped:        ${buckets.unmapped}`);

    const sum = buckets.readyToShip + buckets.pickupPending + buckets.inTransit + buckets.delivered + buckets.ndr + buckets.rto + buckets.otherStatus;
    console.log(`  Total Sum: ${sum} (Assigned Shipments: ${assignedShipments.length}, Match: ${sum === assignedShipments.length})`);
  }

  process.exit(0);
}

testCorrectedMapping().catch(console.error);

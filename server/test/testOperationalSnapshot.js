import 'dotenv/config';
import { getShiprocketOperationalSnapshot } from '../services/shiprocketParityAuditService.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

async function testSnapshot() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  console.log('================================================================');
  console.log('TESTING CANONICAL getShiprocketOperationalSnapshot');
  console.log('================================================================\n');

  // Test Last 90 Days (May 29 – Aug 27)
  const snap90 = await getShiprocketOperationalSnapshot({
    tenantId,
    savedScope: scope,
    startDate: '2026-05-29',
    endDate: '2026-08-27'
  });
  console.log('=== Last 90 Days Snapshot (May 29 – Aug 27) ===\n', JSON.stringify(snap90, null, 2));

  // Test Last 30 Days (Jul 28 – Aug 27)
  const snap30 = await getShiprocketOperationalSnapshot({
    tenantId,
    savedScope: scope,
    preset: 'last_30d'
  });
  console.log('\n=== Last 30 Days Snapshot ===\n', JSON.stringify(snap30, null, 2));

  // Test Last 7 Days (Aug 21 – Aug 27)
  const snap7 = await getShiprocketOperationalSnapshot({
    tenantId,
    savedScope: scope,
    preset: 'last_7d'
  });
  console.log('\n=== Last 7 Days Snapshot ===\n', JSON.stringify(snap7, null, 2));

  process.exit(0);
}

testSnapshot().catch(console.error);

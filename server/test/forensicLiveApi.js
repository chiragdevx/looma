import 'dotenv/config';
import { queryAllAsync } from '../db/database.js';
import { getLogisticsScope, matchesLogisticsScope } from '../services/logisticsScopeService.js';
import { getShiprocketAuthToken } from '../services/shiprocketDirectService.js';

async function forensicDeepDive() {
  const tenantId = 'buddhaji';
  const scope = await getLogisticsScope(tenantId, 'shiprocket');

  // Let's query live Shiprocket API for shipments/orders to inspect raw provider fields
  try {
    const token = await getShiprocketAuthToken(tenantId);
    console.log('Got Shiprocket Auth Token.');

    // Fetch 1 page of live shipments
    const shipRes = await fetch('https://apiv2.shiprocket.in/v1/external/shipments?per_page=10', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (shipRes.ok) {
      const shipData = await shipRes.json();
      console.log('Live Shipments API sample keys:', Object.keys(shipData.data?.[0] || {}));
      console.log('Live Shipment sample:', JSON.stringify(shipData.data?.[0], null, 2));
    } else {
      console.log('Shipments endpoint status:', shipRes.status);
    }

    // Fetch 1 page of live orders
    const ordRes = await fetch('https://apiv2.shiprocket.in/v1/external/orders?per_page=5', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (ordRes.ok) {
      const ordData = await ordRes.json();
      console.log('Live Orders API sample keys:', Object.keys(ordData.data?.[0] || {}));
      console.log('Live Order sample status fields:', {
        status: ordData.data?.[0]?.status,
        status_code: ordData.data?.[0]?.status_code,
        shipments: ordData.data?.[0]?.shipments?.map(s => ({
          id: s.id,
          status: s.status,
          status_code: s.status_code,
          courier_name: s.courier_name,
          awb: s.awb
        }))
      });
    }
  } catch (e) {
    console.log('Live API query note:', e.message);
  }

  process.exit(0);
}

forensicDeepDive().catch(console.error);

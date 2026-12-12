// Diagnosis: Freeze current Last30 population and check status code -> bucket mapping
import { getShiprocketAuthToken, getBaseUrl, normalizeRawDateToIso } from '../services/shiprocketDirectService.js';
import { getLogisticsScope } from '../services/logisticsScopeService.js';

const tenantId = 'buddhaji';
const now = new Date();
const kolkataOffset = 5.5 * 60 * 60 * 1000;
const kolkataNow = new Date(now.getTime() + kolkataOffset);
const todayStr = kolkataNow.toISOString().slice(0, 10);
const start30 = new Date(kolkataNow);
start30.setDate(start30.getDate() - 29);
const startStr = start30.toISOString().slice(0, 10);

console.log(`Date range: ${startStr} to ${todayStr}`);

const token = await getShiprocketAuthToken(tenantId);
const scope = await getLogisticsScope(tenantId, 'shiprocket');

let page = 1;
const perPage = 50;
const maxPages = 20;
const allRecords = [];

while (page <= maxPages) {
  const url = `${getBaseUrl()}/orders?page=${page}&per_page=${perPage}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
  });
  if (!res.ok) break;
  const json = await res.json();
  const data = json.data || [];
  if (data.length === 0) break;
  
  for (const order of data) {
    const chId = String(order.channel_id || '').trim();
    const pkLocation = String(order.pickup_location || '').trim();
    const matchingChannel = scope.channels.find(c => {
      const sId = String(c.channelId || c.id || '').trim();
      return sId && chId && sId === chId;
    });
    if (!matchingChannel) continue;
    const allowedPickups = matchingChannel.pickupLocations;
    if (allowedPickups && Array.isArray(allowedPickups) && allowedPickups.length > 0) {
      if (!pkLocation) continue;
      const norm = allowedPickups.map(p => String(p).trim().toLowerCase());
      if (!norm.includes(pkLocation.toLowerCase())) continue;
    }
    const rawDate = order.order_date || order.created_at || '';
    const isoDate = normalizeRawDateToIso(rawDate);
    if (isoDate && isoDate < startStr) continue;
    if (isoDate && isoDate > todayStr) continue;
    
    const st = String(order.status || '').trim();
    const code = Number(order.status_code);
    let shipmentCode = code;
    let shipmentStatus = st;
    if (Array.isArray(order.shipments) && order.shipments.length > 0) {
      shipmentCode = Number(order.shipments[0].status_code || code);
      shipmentStatus = String(order.shipments[0].status || st).trim();
    }
    
    allRecords.push({ id: order.id, status: st, status_code: code, shipment_status: shipmentStatus, shipment_code: shipmentCode, awb: order.awb_code || (order.shipments?.[0]?.awb || '') });
  }
  if (data.length < perPage) break;
  page++;
}

console.log(`\nTotal in-scope, in-date records: ${allRecords.length}`);

const statusCodeCounts = {};
for (const r of allRecords) {
  const key = `${r.status_code}|${r.status}`;
  statusCodeCounts[key] = (statusCodeCounts[key] || 0) + 1;
}

console.log('\n--- RAW ORDER-LEVEL STATUS DISTRIBUTION ---');
for (const [key, count] of Object.entries(statusCodeCounts).sort((a, b) => b[1] - a[1])) {
  const [code, name] = key.split('|');
  console.log(`  Code ${code.padStart(3)} | ${name.padEnd(25)} : ${String(count).padStart(4)}`);
}

// Also show shipment-level for assigned
const shipStatusCounts = {};
for (const r of allRecords) {
  if (r.status_code === 1) continue;
  const key = `${r.shipment_code}|${r.shipment_status}`;
  shipStatusCounts[key] = (shipStatusCounts[key] || 0) + 1;
}

console.log('\n--- SHIPMENT-LEVEL STATUS DISTRIBUTION (assigned only) ---');
for (const [key, count] of Object.entries(shipStatusCounts).sort((a, b) => b[1] - a[1])) {
  const [code, name] = key.split('|');
  console.log(`  Code ${code.padStart(3)} | ${name.padEnd(25)} : ${String(count).padStart(4)}`);
}

// Current LOOMA bucket vs Correct bucket
function currentLoomaBucket(code, status) {
  const st = String(status || '').toUpperCase();
  if (code === 1 || st === 'NEW') return 'UNFULFILLED';
  if (code === 7 || st === 'DELIVERED') return 'DELIVERED';
  if ([16, 10, 55, 15, 45].includes(code) || st.includes('RTO')) return 'RTO';
  if ([36, 12, 21].includes(code) || st.includes('UNDELIVERED') || st.includes('NDR')) return 'NDR';
  if ([4, 11, 8, 24, 23].includes(code) || st.includes('PICKUP') || st.includes('MANIFEST')) return 'PICKUP_PENDING';
  if ([35, 44, 13, 14].includes(code) || st.includes('EXCEPTION') || st.includes('MISROUTED')) return 'OTHER';
  return 'IN_TRANSIT';
}

function correctBucket(code, status) {
  const st = String(status || '').toUpperCase();
  if (st.includes('RTO')) return 'RTO';
  if (code === 1 || st === 'NEW') return 'UNFULFILLED';
  if (code === 7 || st === 'DELIVERED') return 'DELIVERED';
  if ([9, 10, 15, 45, 55].includes(code)) return 'RTO';
  if (code === 16 || code === 22) return 'CANCELLED';
  if (code === 12 || code === 21) return 'NDR';
  if (code === 36) return 'IN_TRANSIT';
  if ([3, 4, 8, 11, 23, 24].includes(code) || st.includes('PICKUP') || st.includes('MANIFEST')) return 'PICKUP_PENDING';
  if ([13, 14, 35, 44].includes(code) || st.includes('LOST') || st.includes('DAMAGE')) return 'OTHER';
  if ([6, 17, 18, 19, 20, 38, 39, 41, 42, 46].includes(code) || st.includes('TRANSIT') || st.includes('SHIPPED') || st.includes('OFD') || st.includes('OUT FOR DELIVERY')) return 'IN_TRANSIT';
  return 'UNKNOWN';
}

const currentBuckets = {};
const correctBuckets = {};
const misclassified = [];

for (const r of allRecords) {
  const useCode = r.status_code === 1 ? r.status_code : r.shipment_code;
  const useSt = r.status_code === 1 ? r.status : r.shipment_status;
  const cur = currentLoomaBucket(useCode, useSt);
  const cor = correctBucket(useCode, useSt);
  currentBuckets[cur] = (currentBuckets[cur] || 0) + 1;
  correctBuckets[cor] = (correctBuckets[cor] || 0) + 1;
  if (cur !== cor) {
    misclassified.push({ id: r.id, status: useSt, code: useCode, currentBucket: cur, correctBucket: cor });
  }
}

console.log('\n--- CURRENT LOOMA SNAPSHOT BUCKETS ---');
for (const [b, c] of Object.entries(currentBuckets).sort((a,b) => b[1]-a[1])) {
  console.log(`  ${b.padEnd(20)}: ${String(c).padStart(4)}`);
}

console.log('\n--- CORRECT BUCKETS (proposed) ---');
for (const [b, c] of Object.entries(correctBuckets).sort((a,b) => b[1]-a[1])) {
  console.log(`  ${b.padEnd(20)}: ${String(c).padStart(4)}`);
}

console.log(`\n--- MISCLASSIFIED RECORDS: ${misclassified.length} ---`);
const moveGroups = {};
for (const m of misclassified) {
  const key = `${m.currentBucket} -> ${m.correctBucket}`;
  if (!moveGroups[key]) moveGroups[key] = { count: 0, codes: {} };
  moveGroups[key].count++;
  const ck = `${m.code}|${m.status}`;
  moveGroups[key].codes[ck] = (moveGroups[key].codes[ck] || 0) + 1;
}

for (const [move, info] of Object.entries(moveGroups).sort((a,b) => b[1].count - a[1].count)) {
  console.log(`\n  ${move}: ${info.count} records`);
  for (const [ck, cnt] of Object.entries(info.codes).sort((a,b) => b[1] - a[1])) {
    console.log(`    ${ck}: ${cnt}`);
  }
}

process.exit(0);

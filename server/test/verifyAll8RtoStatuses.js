import { classifyShiprocketShipmentStatus, CANONICAL_SHIPMENT_STATUS } from '../services/shiprocketClassifier.js';

const rtoStatusesToVerify = [
  'RTO Initiated',
  'RTO In Transit',
  'RTO NDR',
  'RTO OFD',
  'RTO Delivered',
  'RTO Acknowledged',
  'RTO Lock',
  'RTO Requested'
];

console.log('=== VERIFYING ALL 8 SHIPROCKET RTO STATUSES ===\n');

for (const status of rtoStatusesToVerify) {
  const classification = classifyShiprocketShipmentStatus(status, status);
  const isRto = classification === CANONICAL_SHIPMENT_STATUS.FINAL_RTO || classification === CANONICAL_SHIPMENT_STATUS.ACTIVE_RTO;
  console.log(`Status: "${status}" -> Classified as: ${classification} | Included in RTO Pipeline: ${isRto ? 'YES' : 'NO'}`);
}

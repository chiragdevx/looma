import 'dotenv/config';
import { getAutoNdrRecoveryStats } from '../services/productDeliveryRateService.js';

async function testNdr() {
  console.log('Testing getAutoNdrRecoveryStats...');
  const res = await getAutoNdrRecoveryStats('buddhaji', { preset: 'last_7d' });
  console.log('Result:', res);
  process.exit(0);
}

testNdr().catch(console.error);

import { executeAsync } from '../db/database.js';

async function del() {
  await executeAsync(`DELETE FROM shiprocket_ledger WHERE awb_code = '371599078566'`);
  console.log('Successfully deleted out-of-scope awb 371599078566');
}

del().catch(console.error);

import { getDb, queryAllAsync } from '../db/database.js';

async function main() {
  await getDb();
  const cols = await queryAllAsync("SELECT column_name FROM information_schema.columns WHERE table_name = 'tenant_connections'");
  console.log('Columns in tenant_connections:', cols.map(c => c.column_name));
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

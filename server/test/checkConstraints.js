import { queryAllAsync } from '../db/database.js';

async function checkConstraints() {
  const constraints = await queryAllAsync(`
    SELECT conname, contype, pg_get_constraintdef(c.oid)
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE conrelid = 'shiprocket_ledger'::regclass
  `);
  console.table(constraints);
}

checkConstraints().catch(console.error);

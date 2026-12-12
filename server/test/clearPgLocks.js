import dotenv from 'dotenv';
dotenv.config();
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL,
  host: process.env.PGHOST,
  port: process.env.PGPORT ? parseInt(process.env.PGPORT, 10) : 5432,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  ssl: false
});

async function clearLocks() {
  const res = await pool.query(`
    SELECT pid, state, query 
    FROM pg_stat_activity 
    WHERE datname = 'looma_dev' AND pid != pg_backend_pid()
  `);
  console.log('Found active connections:', res.rows.length);

  for (const row of res.rows) {
    if (row.state === 'active' && !row.query.includes('pg_stat_activity')) {
      try {
        await pool.query(`SELECT pg_terminate_backend(${row.pid})`);
        console.log(`Terminated stuck query on pid ${row.pid}:`, row.query.substring(0, 60));
      } catch (err) {
        console.warn(`Could not terminate ${row.pid}:`, err.message);
      }
    }
  }

  await pool.end();
}

clearLocks().catch(console.error);

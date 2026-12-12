import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const database = databaseUrl ? new URL(databaseUrl) : null;
const localPostgres = database?.pathname === '/looma_dev' && ['localhost', '127.0.0.1'].includes(database.hostname);

test('a ready client Test schema starts with one read and no startup writes', { skip: !localPostgres }, async t => {
  const inspector = new pg.Client({ connectionString: databaseUrl, options: '-c search_path=looma_client_test' });
  await inspector.connect();
  const ready = await inspector.query("SELECT to_regclass('looma_client_test.schema_v5') IS NOT NULL AS ready");
  await inspector.end();
  if (!ready.rows[0].ready) {
    t.skip('The isolated local client Test schema has not been installed');
    return;
  }

  process.env.LOOMA_CLIENT_TEST_DATABASE = 'true';
  const statements = [];
  const originalQuery = pg.Client.prototype.query;
  t.mock.method(pg.Client.prototype, 'query', function (...args) {
    statements.push(typeof args[0] === 'string' ? args[0].trim() : args[0].text.trim());
    return originalQuery.apply(this, args);
  });

  const { initApp } = await import('../index.js');
  const { closeDb } = await import('../db/database.js');
  t.after(closeDb);
  await Promise.all([initApp(), initApp()]);

  assert.equal(statements.length, 1);
  assert.match(statements[0], /^SELECT current_schema\(\).*looma_client_test\.schema_v5/s);
});

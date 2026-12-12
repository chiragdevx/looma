import dotenv from 'dotenv';
import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { normalizeRawDateToIso } from '../utils/dateResolver.js';

// Ensure environment variables are loaded regardless of current working directory
const envPaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, '$1')), '..', '.env'),
  path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, '$1')), '..', '..', '.env')
];
for (const ep of envPaths) {
  if (fs.existsSync(ep)) {
    dotenv.config({ path: ep });
    break;
  }
}

const { Pool } = pg;
const clientTestDatabase = process.env.LOOMA_CLIENT_TEST_DATABASE === 'true';
const shiprocketGeographySchema = `
  CREATE TABLE IF NOT EXISTS shiprocket_order_geography (
    tenant_id TEXT NOT NULL,
    shiprocket_order_id TEXT NOT NULL,
    destination_state TEXT NOT NULL,
    order_value NUMERIC,
    PRIMARY KEY (tenant_id, shiprocket_order_id)
  )
`;

let sqliteDb = null;
let pgPool = null;
let isPostgres = false;
let isInitialized = false;

// Ensure database storage directory exists (safe for read-only serverless environments)
const dbDir = path.resolve(process.cwd(), 'database');
try {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
  }
} catch (e) {
  // Read-only filesystem in serverless environments (Vercel / AWS Lambda)
}

export function resolveDbPath() {
  const candidatePaths = [
    path.resolve(process.cwd(), 'server', 'data', 'pl_tracker.sqlite'),
    path.resolve(process.cwd(), 'data', 'pl_tracker.sqlite'),
    path.resolve(dbDir, 'tracker.sqlite'),
    path.resolve(process.cwd(), 'server', 'database', 'tracker.sqlite')
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p) && fs.statSync(p).size > 10000) {
      return p;
    }
  }
  return path.resolve(dbDir, 'tracker.sqlite');
}

const dbPath = resolveDbPath();

/**
 * Initializes SQLite Schema & Tables (for local dev / testing)
 */
function initSqliteSchema(db) {
  db.run(shiprocketGeographySchema);
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      picture TEXT,
      google_id TEXT,
      password_hash TEXT,
      auth_provider TEXT DEFAULT 'google',
      role TEXT DEFAULT 'admin',
      must_change_password BOOLEAN DEFAULT FALSE,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sku TEXT,
      shopify_product_id TEXT,
      variant_id TEXT,
      shopify_variant_id TEXT,
      image_url TEXT,
      featured_image_url TEXT,
      status TEXT DEFAULT 'active',
      source_provider TEXT DEFAULT 'SHOPIFY',
      sourcing_cost REAL DEFAULT NULL,
      packaging_cost REAL DEFAULT NULL,
      landed_cogs REAL DEFAULT NULL,
      cod_price REAL NOT NULL DEFAULT 0.0,
      prepaid_price REAL NOT NULL DEFAULT 0.0,
      cod_del_rate REAL NOT NULL DEFAULT 70.0,
      prepaid_del_rate REAL NOT NULL DEFAULT 100.0,
      product_gst_slab REAL DEFAULT NULL,
      pg_fee_rate REAL NOT NULL DEFAULT 0.02,
      magic_checkout_fee_rate REAL NOT NULL DEFAULT 0.0065,
      meta_rules TEXT DEFAULT '[]',
      tenant_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_tenant_variant ON products(tenant_id, variant_id);
    CREATE INDEX IF NOT EXISTS idx_products_tenant_sku ON products(tenant_id, sku);

    CREATE TABLE IF NOT EXISTS shopify_orders (
      id TEXT PRIMARY KEY,
      shopify_order_id TEXT NOT NULL,
      date TEXT NOT NULL,
      sku TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      payment_gateway TEXT NOT NULL,
      total_gmv REAL NOT NULL,
      subtotal_price REAL NOT NULL,
      total_tax REAL NOT NULL,
      financial_status TEXT,
      fulfillment_status TEXT,
      customer_city TEXT,
      customer_state TEXT,
      quantity INTEGER,
      line_item_id TEXT,
      tags TEXT DEFAULT '',
      cancelled_at TEXT,
      cancel_reason TEXT,
      refunded_amount REAL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta_insights (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      campaign_id TEXT NOT NULL,
      campaign_name TEXT NOT NULL,
      adset_id TEXT,
      adset_name TEXT,
      ad_id TEXT,
      ad_name TEXT,
      spend_base REAL NOT NULL,
      impressions INTEGER DEFAULT 0,
      clicks INTEGER DEFAULT 0,
      purchases INTEGER DEFAULT 0,
      video_views INTEGER DEFAULT 0,
      attributed_product_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shiprocket_ledger (
      id TEXT PRIMARY KEY,
      awb_code TEXT NOT NULL UNIQUE,
      order_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      order_date TEXT NOT NULL,
      status TEXT NOT NULL,
      raw_status TEXT DEFAULT '',
      channel_id TEXT DEFAULT '',
      channel_name TEXT DEFAULT '',
      pickup_location TEXT DEFAULT '',
      pickup_location_id TEXT DEFAULT '',
      pickup_address TEXT DEFAULT '',
      shiprocket_order_id TEXT DEFAULT '',
      channel_order_id TEXT DEFAULT '',
      shipment_id TEXT DEFAULT '',
      courier_name TEXT DEFAULT '',
      forward_freight REAL DEFAULT 0.0,
      rto_freight REAL DEFAULT 0.0,
      weight_discrepancy REAL DEFAULT 0.0,
      cod_charges REAL DEFAULT 0.0,
      gst_deducted REAL DEFAULT 0.0,
      total_deductions REAL DEFAULT 0.0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shiprocket_passbook (
      id TEXT PRIMARY KEY,
      tenant_id TEXT,
      transaction_id TEXT NOT NULL,
      transaction_date TEXT NOT NULL,
      transaction_type TEXT NOT NULL,
      transaction_description TEXT DEFAULT '',
      category TEXT DEFAULT 'UNKNOWN',
      is_shipment_related INTEGER DEFAULT 0,
      amount REAL DEFAULT 0.0,
      net_amount REAL DEFAULT 0.0,
      order_id TEXT DEFAULT '',
      channel_order_id TEXT DEFAULT '',
      shipment_id TEXT DEFAULT '',
      awb_code TEXT DEFAULT '',
      courier_name TEXT DEFAULT '',
      service TEXT DEFAULT '',
      pickup_location TEXT DEFAULT '',
      pickup_location_id TEXT DEFAULT '',
      wallet_balance REAL DEFAULT 0.0,
      raw_data TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_rows (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      del_rate REAL NOT NULL,
      spent_base REAL NOT NULL DEFAULT 0,
      orders INTEGER NOT NULL DEFAULT 0,
      sourcing_cost REAL NOT NULL DEFAULT 100,
      selling_price REAL NOT NULL DEFAULT 500,
      shipping_cost REAL NOT NULL DEFAULT 63,
      notes TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_cost_history (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      sku TEXT,
      landed_cogs REAL NOT NULL,
      sourcing_cost REAL NOT NULL,
      packaging_cost REAL,
      product_gst_slab REAL DEFAULT NULL,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      note TEXT DEFAULT '',
      source_reference TEXT DEFAULT 'MANUAL',
      tenant_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mcp_sync_logs (
      id TEXT PRIMARY KEY,
      sync_type TEXT NOT NULL,
      status TEXT NOT NULL,
      records_synced INTEGER DEFAULT 0,
      details TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      date_from TEXT,
      date_to TEXT,
      channel TEXT,
      orders_count INTEGER
    );

    CREATE TABLE IF NOT EXISTS manual_costs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT DEFAULT 'default',
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      base_amount REAL NOT NULL,
      tax_amount REAL DEFAULT 0.0,
      tax_rate REAL DEFAULT 0.0,
      itc_eligible INTEGER DEFAULT 0,
      is_recurring INTEGER DEFAULT 0,
      recurrence_frequency TEXT DEFAULT 'ONE_TIME',
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      allocation_type TEXT DEFAULT 'PORTFOLIO_OVERHEAD',
      allocated_sku TEXT,
      allocated_channel TEXT,
      notes TEXT DEFAULT '',
      evidence_url TEXT,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      deleted_at TEXT,
      deleted_by TEXT,
      audit_history TEXT DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS tenant_connections (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      category TEXT NOT NULL,
      display_name TEXT NOT NULL,
      status TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      auth_type TEXT DEFAULT 'direct_api',
      account_identifier TEXT,
      account_name TEXT,
      credentials_encrypted TEXT,
      config_json TEXT,
      last_attempt_at TEXT,
      last_success_at TEXT,
      last_failure_at TEXT,
      last_error_code TEXT,
      last_error_summary TEXT,
      data_start_at TEXT,
      data_end_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, provider)
    );

    CREATE TABLE IF NOT EXISTS connector_sync_runs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      records_fetched INTEGER DEFAULT 0,
      records_written INTEGER DEFAULT 0,
      records_skipped INTEGER DEFAULT 0,
      sanitized_error_summary TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS logistics_connections (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'CONNECTED',
      account_id TEXT,
      account_name TEXT,
      last_sync_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, provider)
    );

    CREATE TABLE IF NOT EXISTS logistics_scope_channels (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'shiprocket',
      provider_channel_id TEXT NOT NULL,
      provider_channel_name TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, provider, provider_channel_id)
    );

    CREATE TABLE IF NOT EXISTS logistics_scope_pickup_locations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'shiprocket',
      provider_channel_id TEXT NOT NULL,
      provider_pickup_location_id TEXT NOT NULL,
      provider_pickup_location_name TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, provider, provider_channel_id, provider_pickup_location_id)
    );

    CREATE TABLE IF NOT EXISTS tenant_memberships (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      created_at TEXT NOT NULL,
      UNIQUE(user_id, tenant_id)
    );

    CREATE TABLE IF NOT EXISTS team_invitations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'basic_access',
      invited_by TEXT,
      token TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'PENDING',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      accepted_at TEXT,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS product_delivery_rates (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'COD',
      manual_delivery_rate REAL,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, sku, payment_mode)
    );

    CREATE TABLE IF NOT EXISTS monthly_delivery_rate_snapshots (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      month TEXT NOT NULL,
      sku TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'COD',
      placed_orders INTEGER NOT NULL DEFAULT 0,
      delivered_orders INTEGER NOT NULL DEFAULT 0,
      final_rto_orders INTEGER NOT NULL DEFAULT 0,
      unresolved_orders INTEGER NOT NULL DEFAULT 0,
      observed_delivery_rate REAL,
      final_delivery_rate REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      frozen_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      provenance TEXT DEFAULT 'AUTOMATIC_FREEZE',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, month, sku, payment_mode, version)
    );

    CREATE TABLE IF NOT EXISTS financial_cost_rules (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'PAYMENT_FEES',
      rule_type TEXT NOT NULL,
      source_provider TEXT NOT NULL,
      calculation_basis TEXT,
      rate_percent REAL DEFAULT NULL,
      fixed_amount REAL DEFAULT NULL,
      recurrence_frequency TEXT DEFAULT NULL,
      filters_json TEXT DEFAULT '[]',
      match_mode TEXT DEFAULT 'ALL',
      effective_from TEXT NOT NULL,
      effective_until TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ad_custom_groups (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      group_name TEXT NOT NULL,
      description TEXT,
      ad_keys TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  try { db.run("ALTER TABLE product_delivery_rates ADD COLUMN payment_mode TEXT DEFAULT 'COD'"); } catch (e) {}
  try { db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_prod_del_rate_tenant_sku_mode ON product_delivery_rates(tenant_id, sku, payment_mode)'); } catch (e) {}
  try { db.run('ALTER TABLE shopify_orders ADD COLUMN tags TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE product_delivery_rates ADD COLUMN override_enabled INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
  try { db.run('ALTER TABLE product_delivery_rates ADD COLUMN auto_calculated_rate REAL'); } catch (e) {}
  try { db.run('ALTER TABLE product_delivery_rates ADD COLUMN old_value REAL'); } catch (e) {}
  try { db.run('ALTER TABLE product_delivery_rates ADD COLUMN previous_mode TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE product_delivery_rates ADD COLUMN updated_by TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN manual_delivery_rate REAL DEFAULT NULL'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN manual_cod_del_rate REAL DEFAULT NULL'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN manual_prepaid_del_rate REAL DEFAULT NULL'); } catch (e) {}
  try { db.run('ALTER TABLE product_cost_history ADD COLUMN packaging_cost REAL'); } catch (e) {}
  try { db.run('ALTER TABLE manual_costs ADD COLUMN notes TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE manual_costs ADD COLUMN evidence_url TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE manual_costs ADD COLUMN is_active INTEGER DEFAULT 1'); } catch (e) {}
  try { db.run('ALTER TABLE manual_costs ADD COLUMN deleted_at TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE manual_costs ADD COLUMN deleted_by TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN raw_status TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN channel_id TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN channel_name TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN pickup_location TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN pickup_location_id TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN pickup_address TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN shiprocket_order_id TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN channel_order_id TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN had_ndr INTEGER DEFAULT 0'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN first_ndr_at TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN latest_ndr_at TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN ndr_attempt_count INTEGER DEFAULT 0'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN eventual_outcome TEXT DEFAULT "UNRESOLVED"'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN eventual_outcome_at TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shopify_orders ADD COLUMN quantity INTEGER DEFAULT 1'); } catch (e) {}
  try { db.run('ALTER TABLE shopify_orders ADD COLUMN line_item_id TEXT DEFAULT ""'); } catch (e) {}
  try { db.run('ALTER TABLE shopify_orders ADD COLUMN fulfillment_tracking TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN shopify_product_url TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN verified_product_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shopify_orders ADD COLUMN tenant_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE shiprocket_ledger ADD COLUMN tenant_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN tenant_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN ad_account_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN ad_account_name TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN business_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE meta_insights ADD COLUMN business_name TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN tenant_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN status TEXT DEFAULT "active"'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN source_provider TEXT DEFAULT "SHOPIFY"'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN shopify_variant_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN image_url TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE products ADD COLUMN featured_image_url TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE product_cost_history ADD COLUMN tenant_id TEXT'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant_date ON shopify_orders(tenant_id, date)'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant_sku ON shopify_orders(tenant_id, sku, date)'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_date ON shiprocket_ledger(tenant_id, order_date)'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_sku ON shiprocket_ledger(tenant_id, sku, order_date)'); } catch (e) {}
  try { db.run('ALTER TABLE users ADD COLUMN password_hash TEXT'); } catch (e) {}
  try { db.run("ALTER TABLE users ADD COLUMN auth_provider TEXT DEFAULT 'google'"); } catch (e) {}
  try { db.run('ALTER TABLE users ADD COLUMN must_change_password BOOLEAN DEFAULT FALSE'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_meta_insights_tenant_date ON meta_insights(tenant_id, date)'); } catch (e) {}
  try { db.run('CREATE INDEX IF NOT EXISTS idx_meta_insights_ad_account ON meta_insights(tenant_id, ad_account_id, date)'); } catch (e) {}

  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS ai_chat_sessions (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT,
        title TEXT NOT NULL,
        messages_json TEXT NOT NULL,
        channel TEXT DEFAULT 'all',
        sku TEXT DEFAULT 'ALL',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    db.run('CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_tenant ON ai_chat_sessions(tenant_id, updated_at DESC);');
  } catch (e) {}

  // Reconcile shiprocket_ledger SKU with genuine shopify_orders SKU
  try {
    db.run(`
      UPDATE shiprocket_ledger
      SET sku = (
        SELECT so.sku FROM shopify_orders so
        WHERE (REPLACE(REPLACE(shiprocket_ledger.order_id, '#', ''), ' ', '') = REPLACE(REPLACE(so.shopify_order_id, '#', ''), ' ', '')
           OR REPLACE(REPLACE(shiprocket_ledger.channel_order_id, '#', ''), ' ', '') = REPLACE(REPLACE(so.shopify_order_id, '#', ''), ' ', ''))
          AND so.sku IS NOT NULL AND so.sku != ''
        LIMIT 1
      )
      WHERE EXISTS (
        SELECT 1 FROM shopify_orders so
        WHERE (REPLACE(REPLACE(shiprocket_ledger.order_id, '#', ''), ' ', '') = REPLACE(REPLACE(so.shopify_order_id, '#', ''), ' ', '')
           OR REPLACE(REPLACE(shiprocket_ledger.channel_order_id, '#', ''), ' ', '') = REPLACE(REPLACE(so.shopify_order_id, '#', ''), ' ', ''))
          AND so.sku IS NOT NULL AND so.sku != ''
          AND (shiprocket_ledger.sku IS NULL OR shiprocket_ledger.sku = '' OR shiprocket_ledger.sku = 'S256' OR shiprocket_ledger.sku = 'DEFAULT_SKU' OR shiprocket_ledger.sku != so.sku)
      );
    `);
  } catch (e) {}

  const defaultSettings = {
    mcp_endpoint: 'https://mcp.viasocket.com/mcp/6a732d3b71c941d8f236417a-161998',
    shopify_store: 'buddhaji.myshopify.com',
    default_shipping_cost: '63',
    default_ad_tax_rate: '0.18',
    default_pg_fee_rate: '0.02',
    default_pg_tax_rate: '0.18',
    default_magic_checkout_rate: '0.0065',
    default_channel: 'CUSTOM',
    fallback_cod_delivery_rate: '0.50',
    fallback_prepaid_delivery_rate: '1.00'
  };

  for (const [key, value] of Object.entries(defaultSettings)) {
    const res = db.exec(`SELECT value FROM settings WHERE key = '${key}'`);
    if (!res.length || !res[0].values.length) {
      db.run(`INSERT INTO settings (key, value) VALUES (?, ?)`, [key, value]);
    }
  }

  const activeProductConfigs = [
    { sku: 'S429', cogs: 106, name: 'Mesh Nebulizer', metaRules: '[]' },
    { sku: 'S256', cogs: 248, name: 'Gyro Ball', metaRules: '[]' },
    { sku: 'S533', cogs: 103, name: 'Yoga Pedal Puller', metaRules: '[]' },
    { sku: 'S336', cogs: 128, name: 'Migraine Relief Cap', metaRules: '[]' },
    { sku: 'S561', cogs: 148, name: 'Thigh Exercise Equipment LED', metaRules: '[]' },
    { sku: 'S5000', cogs: 200, name: 'Resistance Tube Kit', metaRules: '[]' },
    { sku: 'S494', cogs: 93, name: 'Eagle Claw / Hand Grip Gripper', metaRules: '[]' },
    { sku: 'S537', cogs: 338, name: 'Mini Body Massage Gun', metaRules: '[]' },
    { sku: 'S107', cogs: 178, name: '12-in-1 Nail Clipper Set', metaRules: '[]' },
    { sku: 'S556', cogs: 718, name: 'Green Hand Massager', metaRules: '[]' }
  ];

  for (const { sku, cogs, name, metaRules } of activeProductConfigs) {
    try {
      const prodCheck = db.exec(`SELECT * FROM products WHERE UPPER(sku) = UPPER('${sku}') OR id = 'prod_${sku.toLowerCase()}'`);
      if (prodCheck.length && prodCheck[0].values.length) {
        db.run(
          `UPDATE products 
           SET landed_cogs = COALESCE(landed_cogs, ?), 
               sourcing_cost = COALESCE(sourcing_cost, ?), 
               packaging_cost = COALESCE(packaging_cost, 0.0), 
               product_gst_slab = COALESCE(product_gst_slab, 0.05),
               meta_rules = CASE 
                 WHEN meta_rules IS NOT NULL AND meta_rules != '[]' AND meta_rules != '' THEN meta_rules 
                 ELSE ? 
               END
           WHERE UPPER(sku) = UPPER(?)`,
          [cogs, cogs, metaRules, sku]
        );
      } else {
        const now = new Date().toISOString();
        db.run(
          `INSERT INTO products 
           (id, name, sku, sourcing_cost, packaging_cost, landed_cogs, cod_price, prepaid_price, cod_del_rate, prepaid_del_rate, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate, meta_rules, tenant_id, created_at)
           VALUES (?, ?, ?, ?, 0.0, ?, 1299.0, 1199.0, 70.0, 100.0, 0.05, 0.02, 0.0065, ?, 'buddhaji', ?)`,
          [`prod_${sku.toLowerCase()}`, name, sku, cogs, cogs, metaRules, now]
        );
      }

      const chRes = db.exec(`SELECT COUNT(*) as count FROM product_cost_history WHERE UPPER(sku) = UPPER('${sku}')`);
      const count = chRes.length && chRes[0].values.length ? chRes[0].values[0][0] : 0;
      if (count === 0) {
        const now = new Date().toISOString();
        db.run(
          `INSERT INTO product_cost_history 
           (id, product_id, sku, landed_cogs, sourcing_cost, effective_from, effective_to, note, source_reference, tenant_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, 'buddhaji', ?, ?)`,
          [
            `cost_${sku.toLowerCase()}_initial_v1`,
            `prod_${sku.toLowerCase()}`,
            sku,
            cogs,
            cogs,
            '1970-01-01T00:00:00.000Z',
            'Initial verified historical baseline (packaging included)',
            'INITIAL_MIGRATION',
            now,
            now
          ]
        );
      }
    } catch (e) {
      console.warn(`Product financial configuration warning for ${sku} in SQLite:`, e.message);
    }
  }
}

/**
 * Initialize PostgreSQL Schema (for Neon / Supabase / Vercel Postgres)
 */
async function initPostgresSchema(pool) {
  if (clientTestDatabase) {
    const { rows: [state] } = await pool.query(`
      SELECT current_schema() AS schema,
        to_regclass('looma_client_test.schema_v5') IS NOT NULL AS ready
    `);
    if (state.schema === 'looma_client_test' && state.ready) return true;
  }

  const client = await pool.connect();
  try {
    if (clientTestDatabase) {
      await client.query('BEGIN');
      await client.query(`
        SELECT pg_advisory_xact_lock(hashtext('looma_client_test.bootstrap'));
        CREATE SCHEMA IF NOT EXISTS looma_client_test;
      `);
      const { rows: [state] } = await client.query(`
        SELECT current_schema() AS schema,
          to_regclass('looma_client_test.schema_v1') IS NOT NULL AS installed,
          to_regclass('looma_client_test.schema_v5') IS NOT NULL AS ready
      `);
      if (state.schema !== 'looma_client_test') throw new Error('Client test schema isolation failed');
      if (state.ready) {
        await client.query('COMMIT');
        return true;
      }
      await client.query(shiprocketGeographySchema);
      if (state.installed) {
        await client.query(`
          ALTER TABLE connector_sync_runs ADD COLUMN IF NOT EXISTS sanitized_error_summary TEXT;
          ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS fulfillment_tracking TEXT;
          ALTER TABLE products ADD COLUMN IF NOT EXISTS shopify_product_url TEXT;
          ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS verified_product_id TEXT;
          CREATE TABLE IF NOT EXISTS looma_client_test.schema_v2 (installed_at timestamptz DEFAULT now());
          CREATE TABLE IF NOT EXISTS looma_client_test.schema_v3 (installed_at timestamptz DEFAULT now());
          CREATE TABLE IF NOT EXISTS looma_client_test.schema_v4 (installed_at timestamptz DEFAULT now());
          CREATE TABLE IF NOT EXISTS looma_client_test.schema_v5 (installed_at timestamptz DEFAULT now());
          COMMIT;
        `);
        return;
      }
    }
    if (!clientTestDatabase) await client.query(shiprocketGeographySchema);
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(255) PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        name VARCHAR(255),
        picture TEXT,
        google_id VARCHAR(255),
        password_hash TEXT,
        auth_provider VARCHAR(50) DEFAULT 'google',
        role VARCHAR(50) DEFAULT 'admin',
        must_change_password BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id VARCHAR(255) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        created_by VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS products (
        id VARCHAR(255) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        sku VARCHAR(255),
        shopify_product_id VARCHAR(255),
        variant_id VARCHAR(255),
        shopify_variant_id VARCHAR(255),
        image_url TEXT,
        featured_image_url TEXT,
        status VARCHAR(50) NOT NULL DEFAULT 'active',
        source_provider VARCHAR(50) NOT NULL DEFAULT 'SHOPIFY',
        sourcing_cost DOUBLE PRECISION DEFAULT NULL,
        packaging_cost DOUBLE PRECISION DEFAULT NULL,
        landed_cogs DOUBLE PRECISION DEFAULT NULL,
        cod_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
        prepaid_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
        cod_del_rate DOUBLE PRECISION DEFAULT NULL,
        prepaid_del_rate DOUBLE PRECISION DEFAULT NULL,
        product_gst_slab DOUBLE PRECISION DEFAULT NULL,
        pg_fee_rate DOUBLE PRECISION DEFAULT NULL,
        magic_checkout_fee_rate DOUBLE PRECISION DEFAULT NULL,
        meta_rules TEXT DEFAULT '[]',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS featured_image_url TEXT;

      CREATE TABLE IF NOT EXISTS shopify_orders (
        id VARCHAR(255) PRIMARY KEY,
        shopify_order_id VARCHAR(255) NOT NULL,
        date VARCHAR(50) NOT NULL,
        sku VARCHAR(255) NOT NULL,
        product_id VARCHAR(255) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        payment_gateway VARCHAR(50) NOT NULL,
        total_gmv DOUBLE PRECISION NOT NULL,
        subtotal_price DOUBLE PRECISION NOT NULL,
        total_tax DOUBLE PRECISION NOT NULL,
        financial_status VARCHAR(50),
        fulfillment_status VARCHAR(50),
        customer_city VARCHAR(255),
        customer_state VARCHAR(255),
        quantity INTEGER,
        line_item_id VARCHAR(255),
        cancelled_at TIMESTAMPTZ,
        cancel_reason VARCHAR(255),
        refunded_amount DOUBLE PRECISION,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS meta_insights (
        id VARCHAR(255) PRIMARY KEY,
        date VARCHAR(50) NOT NULL,
        campaign_id VARCHAR(255) NOT NULL,
        campaign_name VARCHAR(255) NOT NULL,
        adset_id VARCHAR(255),
        adset_name VARCHAR(255),
        ad_id VARCHAR(255),
        ad_name VARCHAR(255),
        spend_base DOUBLE PRECISION NOT NULL,
        impressions INTEGER DEFAULT 0,
        clicks INTEGER DEFAULT 0,
        purchases INTEGER DEFAULT 0,
        video_views INTEGER DEFAULT 0,
        attributed_product_id VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shiprocket_ledger (
        id VARCHAR(255) PRIMARY KEY,
        awb_code VARCHAR(255) NOT NULL UNIQUE,
        order_id VARCHAR(255) NOT NULL,
        sku VARCHAR(255) NOT NULL,
        payment_mode VARCHAR(50) NOT NULL,
        order_date VARCHAR(50) NOT NULL,
        status VARCHAR(100) NOT NULL,
        raw_status VARCHAR(255) DEFAULT '',
        channel_id VARCHAR(100) DEFAULT '',
        channel_name VARCHAR(255) DEFAULT '',
        pickup_location VARCHAR(255) DEFAULT '',
        pickup_location_id VARCHAR(100) DEFAULT '',
        pickup_address TEXT DEFAULT '',
        shiprocket_order_id VARCHAR(100) DEFAULT '',
        channel_order_id VARCHAR(100) DEFAULT '',
        shipment_id VARCHAR(100) DEFAULT '',
        courier_name VARCHAR(255) DEFAULT '',
        forward_freight DOUBLE PRECISION DEFAULT 0.0,
        rto_freight DOUBLE PRECISION DEFAULT 0.0,
        weight_discrepancy DOUBLE PRECISION DEFAULT 0.0,
        cod_charges DOUBLE PRECISION DEFAULT 0.0,
        gst_deducted DOUBLE PRECISION DEFAULT 0.0,
        total_deductions DOUBLE PRECISION DEFAULT 0.0,
        awb_assign_date VARCHAR(50),
        pickup_scheduled_date VARCHAR(50),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shiprocket_passbook (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255),
        transaction_id VARCHAR(255) NOT NULL,
        transaction_date VARCHAR(50) NOT NULL,
        transaction_type VARCHAR(50) NOT NULL,
        transaction_description TEXT DEFAULT '',
        category VARCHAR(100) DEFAULT 'UNKNOWN',
        is_shipment_related BOOLEAN DEFAULT FALSE,
        amount DOUBLE PRECISION DEFAULT 0.0,
        net_amount DOUBLE PRECISION DEFAULT 0.0,
        order_id VARCHAR(255) DEFAULT '',
        channel_order_id VARCHAR(255) DEFAULT '',
        shipment_id VARCHAR(255) DEFAULT '',
        awb_code VARCHAR(255) DEFAULT '',
        courier_name VARCHAR(255) DEFAULT '',
        service VARCHAR(100) DEFAULT '',
        pickup_location VARCHAR(255) DEFAULT '',
        pickup_location_id VARCHAR(100) DEFAULT '',
        wallet_balance DOUBLE PRECISION DEFAULT 0.0,
        raw_data TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tracking_rows (
        id VARCHAR(255) PRIMARY KEY,
        date VARCHAR(50) NOT NULL,
        product_id VARCHAR(255) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        payment_mode VARCHAR(50) NOT NULL,
        del_rate DOUBLE PRECISION NOT NULL,
        spent_base DOUBLE PRECISION NOT NULL DEFAULT 0,
        orders INTEGER NOT NULL DEFAULT 0,
        sourcing_cost DOUBLE PRECISION NOT NULL DEFAULT 100,
        selling_price DOUBLE PRECISION NOT NULL DEFAULT 500,
        shipping_cost DOUBLE PRECISION NOT NULL DEFAULT 63,
        notes TEXT DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS settings (
        key VARCHAR(255) PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS product_cost_history (
        id VARCHAR(255) PRIMARY KEY,
        product_id VARCHAR(255) NOT NULL,
        sku VARCHAR(255),
        landed_cogs DOUBLE PRECISION NOT NULL,
        sourcing_cost DOUBLE PRECISION NOT NULL,
        packaging_cost DOUBLE PRECISION DEFAULT NULL,
        product_gst_slab DOUBLE PRECISION DEFAULT NULL,
        effective_from VARCHAR(50) NOT NULL,
        effective_to VARCHAR(50),
        note TEXT DEFAULT '',
        source_reference VARCHAR(255) DEFAULT 'MANUAL',
        tenant_id VARCHAR(255),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS mcp_sync_logs (
        id VARCHAR(255) PRIMARY KEY,
        sync_type VARCHAR(100) NOT NULL,
        status VARCHAR(50) NOT NULL,
        records_synced INTEGER DEFAULT 0,
        details TEXT,
        started_at TIMESTAMPTZ NOT NULL,
        completed_at TIMESTAMPTZ NOT NULL,
        timestamp TIMESTAMPTZ DEFAULT NOW(),
        date_from VARCHAR(50),
        date_to VARCHAR(50),
        channel VARCHAR(50),
        orders_count INTEGER
      );

      CREATE TABLE IF NOT EXISTS manual_costs (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) DEFAULT 'default',
        name VARCHAR(255) NOT NULL,
        category VARCHAR(100) NOT NULL,
        amount DOUBLE PRECISION NOT NULL,
        base_amount DOUBLE PRECISION NOT NULL,
        tax_amount DOUBLE PRECISION DEFAULT 0.0,
        tax_rate DOUBLE PRECISION DEFAULT 0.0,
        itc_eligible BOOLEAN DEFAULT FALSE,
        is_recurring BOOLEAN DEFAULT FALSE,
        recurrence_frequency VARCHAR(50) DEFAULT 'ONE_TIME',
        effective_from VARCHAR(50) NOT NULL,
        effective_to VARCHAR(50),
        allocation_type VARCHAR(100) DEFAULT 'PORTFOLIO_OVERHEAD',
        allocated_sku VARCHAR(255),
        allocated_channel VARCHAR(255),
        notes TEXT DEFAULT '',
        evidence_url TEXT,
        created_by VARCHAR(255) DEFAULT 'admin',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        is_active BOOLEAN DEFAULT TRUE,
        deleted_at TIMESTAMPTZ,
        deleted_by VARCHAR(255),
        audit_history TEXT DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS tenant_connections (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        provider VARCHAR(100) NOT NULL,
        category VARCHAR(100) NOT NULL,
        display_name VARCHAR(255) NOT NULL,
        status VARCHAR(50) NOT NULL,
        enabled BOOLEAN DEFAULT TRUE,
        auth_type VARCHAR(50) DEFAULT 'direct_api',
        account_identifier VARCHAR(255),
        account_name VARCHAR(255),
        credentials_encrypted TEXT,
        config_json TEXT,
        last_attempt_at TIMESTAMPTZ,
        last_success_at TIMESTAMPTZ,
        last_failure_at TIMESTAMPTZ,
        last_error_code VARCHAR(100),
        last_error_summary TEXT,
        data_start_at TIMESTAMPTZ,
        data_end_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_tenant_provider UNIQUE(tenant_id, provider)
      );

      CREATE TABLE IF NOT EXISTS connector_sync_runs (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        provider VARCHAR(100) NOT NULL,
        status VARCHAR(50) NOT NULL,
        started_at TIMESTAMPTZ NOT NULL,
        finished_at TIMESTAMPTZ,
        records_fetched INTEGER DEFAULT 0,
        records_written INTEGER DEFAULT 0,
        sanitized_error_summary TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS logistics_connections (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        provider VARCHAR(100) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'CONNECTED',
        account_id VARCHAR(255),
        account_name VARCHAR(255),
        last_sync_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_logistics_conn UNIQUE(tenant_id, provider)
      );

      CREATE TABLE IF NOT EXISTS logistics_scope_channels (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        connection_id VARCHAR(255) NOT NULL,
        provider VARCHAR(100) NOT NULL DEFAULT 'shiprocket',
        provider_channel_id VARCHAR(255) NOT NULL,
        provider_channel_name VARCHAR(255),
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_scope_channel UNIQUE(tenant_id, provider, provider_channel_id)
      );

      CREATE TABLE IF NOT EXISTS logistics_scope_pickup_locations (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        connection_id VARCHAR(255) NOT NULL,
        provider VARCHAR(100) NOT NULL DEFAULT 'shiprocket',
        provider_channel_id VARCHAR(255) NOT NULL,
        provider_pickup_location_id VARCHAR(255) NOT NULL,
        provider_pickup_location_name VARCHAR(255),
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_scope_pickup UNIQUE(tenant_id, provider, provider_channel_id, provider_pickup_location_id)
      );

      CREATE INDEX IF NOT EXISTS idx_logistics_scope_ch_tenant ON logistics_scope_channels(tenant_id, provider);
      CREATE INDEX IF NOT EXISTS idx_logistics_scope_pk_tenant ON logistics_scope_pickup_locations(tenant_id, provider, provider_channel_id);

      CREATE TABLE IF NOT EXISTS tenant_memberships (
        id VARCHAR(255) PRIMARY KEY,
        user_id VARCHAR(255) NOT NULL,
        tenant_id VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'member',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_user_tenant UNIQUE(user_id, tenant_id)
      );

      CREATE TABLE IF NOT EXISTS team_invitations (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'basic_access',
        invited_by VARCHAR(255),
        token VARCHAR(255) UNIQUE,
        status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        accepted_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS product_delivery_rates (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        sku VARCHAR(255) NOT NULL,
        payment_mode VARCHAR(50) NOT NULL DEFAULT 'COD',
        manual_delivery_rate DOUBLE PRECISION,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_tenant_sku_mode_delivery UNIQUE(tenant_id, sku, payment_mode)
      );

      CREATE TABLE IF NOT EXISTS financial_cost_rules (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        category VARCHAR(100) NOT NULL DEFAULT 'PAYMENT_FEES',
        rule_type VARCHAR(50) NOT NULL,
        source_provider VARCHAR(100) NOT NULL,
        calculation_basis VARCHAR(100),
        rate_percent DOUBLE PRECISION,
        fixed_amount DOUBLE PRECISION,
        recurrence_frequency VARCHAR(50),
        filters_json TEXT DEFAULT '[]',
        match_mode VARCHAR(20) DEFAULT 'ALL',
        effective_from VARCHAR(50) NOT NULL,
        effective_until VARCHAR(50),
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS ad_custom_groups (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        sku VARCHAR(255) NOT NULL,
        group_name VARCHAR(255) NOT NULL,
        description TEXT,
        ad_keys TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_ad_custom_groups_tenant_sku ON ad_custom_groups(tenant_id, sku);

      CREATE TABLE IF NOT EXISTS ai_chat_sessions (
        id VARCHAR(255) PRIMARY KEY,
        tenant_id VARCHAR(255) NOT NULL,
        user_id VARCHAR(255),
        title TEXT NOT NULL,
        messages_json TEXT NOT NULL,
        channel VARCHAR(50) DEFAULT 'all',
        sku VARCHAR(255) DEFAULT 'ALL',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_tenant ON ai_chat_sessions(tenant_id, updated_at DESC);
    `);

    // The NDR index below needs tenant_id before the rest of the column migrations.
    await client.query('ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255)');
    await client.query('ALTER TABLE connector_sync_runs ADD COLUMN IF NOT EXISTS sanitized_error_summary TEXT');

    // Safe, idempotent non-destructive migrations for production Neon schema
    await client.query(`
      DO $$ 
      BEGIN 
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS video_views INTEGER DEFAULT 0;
        ALTER TABLE ad_custom_groups ADD COLUMN IF NOT EXISTS description TEXT;
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(50) DEFAULT 'COD';
        ALTER TABLE products ADD COLUMN IF NOT EXISTS manual_delivery_rate DOUBLE PRECISION DEFAULT NULL;
        ALTER TABLE products ADD COLUMN IF NOT EXISTS manual_cod_del_rate DOUBLE PRECISION DEFAULT NULL;
        ALTER TABLE products ADD COLUMN IF NOT EXISTS manual_prepaid_del_rate DOUBLE PRECISION DEFAULT NULL;
        ALTER TABLE manual_costs ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
        ALTER TABLE manual_costs ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
        ALTER TABLE manual_costs ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(255);
      EXCEPTION 
      WHEN OTHERS THEN NULL;
      END $$;
      DO $$ 
      BEGIN 
        ALTER TABLE products ALTER COLUMN product_gst_slab DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN sourcing_cost DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN landed_cogs DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN packaging_cost DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN cod_del_rate DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN prepaid_del_rate DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN pg_fee_rate DROP NOT NULL;
        ALTER TABLE products ALTER COLUMN magic_checkout_fee_rate DROP NOT NULL;
        ALTER TABLE connector_sync_runs ADD COLUMN IF NOT EXISTS records_skipped INTEGER DEFAULT 0;
        ALTER TABLE product_cost_history ADD COLUMN IF NOT EXISTS packaging_cost DOUBLE PRECISION;
      EXCEPTION 
        WHEN OTHERS THEN NULL;
      END $$;

      DO $$ 
      BEGIN 
        ALTER TABLE products DROP CONSTRAINT IF EXISTS chk_product_gst_slab;
        ALTER TABLE products ADD CONSTRAINT chk_product_gst_slab CHECK (product_gst_slab IS NULL OR product_gst_slab IN (0.03, 0.05, 0.18));
      EXCEPTION 
        WHEN OTHERS THEN NULL;
      END $$;

      DO $$ 
      BEGIN 
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS id VARCHAR(255);
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS raw_status VARCHAR(255) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS channel_id VARCHAR(100) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS channel_name VARCHAR(255) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS pickup_location VARCHAR(255) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS pickup_location_id VARCHAR(100) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS pickup_address TEXT DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS shiprocket_order_id VARCHAR(100) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS channel_order_id VARCHAR(100) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS shipment_id VARCHAR(100) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS courier_name VARCHAR(255) DEFAULT '';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS had_ndr BOOLEAN DEFAULT FALSE;
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS first_ndr_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS latest_ndr_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS ndr_attempt_count INTEGER DEFAULT 0;
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS eventual_outcome VARCHAR(50) DEFAULT 'UNRESOLVED';
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS eventual_outcome_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS awb_assign_date VARCHAR(50);
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS pickup_scheduled_date VARCHAR(50);
        CREATE INDEX IF NOT EXISTS idx_sr_ledger_awb_assign_date ON shiprocket_ledger(tenant_id, awb_assign_date);
        ALTER TABLE meta_insights ALTER COLUMN campaign_id DROP NOT NULL;
      EXCEPTION 
        WHEN OTHERS THEN NULL;
      END $$;

      -- Add real quantity, line_item_id, and tenant_id columns to tables (idempotent)
      DO $$
      BEGIN
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS quantity INTEGER;
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS line_item_id VARCHAR(255);
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS tags TEXT DEFAULT '';
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(255);
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS refunded_amount DOUBLE PRECISION;
        ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255);
        ALTER TABLE shiprocket_ledger ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255);
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255);
        ALTER TABLE products ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255);
        ALTER TABLE product_cost_history ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(255);
        CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant ON shopify_orders(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant_date ON shopify_orders(tenant_id, date);
        CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant_sku ON shopify_orders(tenant_id, sku, date);
        CREATE INDEX IF NOT EXISTS idx_shopify_orders_tenant_order_id ON shopify_orders(tenant_id, shopify_order_id);

        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant ON shiprocket_ledger(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_date ON shiprocket_ledger(tenant_id, order_date);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_sku ON shiprocket_ledger(tenant_id, sku, order_date);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_order_id ON shiprocket_ledger(tenant_id, order_id);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_tenant_chan_ord ON shiprocket_ledger(tenant_id, channel_order_id);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_ledger_ndr ON shiprocket_ledger(tenant_id, had_ndr, first_ndr_at);

        CREATE INDEX IF NOT EXISTS idx_shiprocket_passbook_tenant ON shiprocket_passbook(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_passbook_tenant_date ON shiprocket_passbook(tenant_id, transaction_date);
        CREATE INDEX IF NOT EXISTS idx_shiprocket_passbook_tenant_awb ON shiprocket_passbook(tenant_id, awb_code);

        CREATE INDEX IF NOT EXISTS idx_meta_insights_tenant ON meta_insights(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_meta_insights_tenant_date ON meta_insights(tenant_id, date);
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS ad_account_id VARCHAR(255);
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS ad_account_name VARCHAR(255);
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS business_id VARCHAR(255);
        ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS business_name VARCHAR(255);
        CREATE INDEX IF NOT EXISTS idx_meta_insights_ad_account ON meta_insights(tenant_id, ad_account_id, date);

        CREATE INDEX IF NOT EXISTS idx_products_tenant ON products(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_products_tenant_sku ON products(tenant_id, sku);
        CREATE INDEX IF NOT EXISTS idx_product_cost_history_tenant ON product_cost_history(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_product_cost_history_tenant_sku ON product_cost_history(tenant_id, sku, effective_from);

        CREATE INDEX IF NOT EXISTS idx_tenant_memberships_user ON tenant_memberships(user_id);
        CREATE INDEX IF NOT EXISTS idx_tenant_memberships_tenant ON tenant_memberships(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_invitations_tenant ON team_invitations(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_invitations_email ON team_invitations(email);
        CREATE INDEX IF NOT EXISTS idx_invitations_token ON team_invitations(token);
        CREATE INDEX IF NOT EXISTS idx_financial_cost_rules_tenant ON financial_cost_rules(tenant_id);

        -- Delivery rate override audit columns and unique constraint migration
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS override_enabled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS auto_calculated_rate DOUBLE PRECISION;
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS old_value DOUBLE PRECISION;
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS previous_mode TEXT;
        ALTER TABLE product_delivery_rates ADD COLUMN IF NOT EXISTS updated_by TEXT;

        -- Catalog source truth & multi-tenant identity migration
        ALTER TABLE products ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'active';
        ALTER TABLE products ADD COLUMN IF NOT EXISTS source_provider VARCHAR(50) NOT NULL DEFAULT 'SHOPIFY';
        ALTER TABLE products ADD COLUMN IF NOT EXISTS shopify_variant_id VARCHAR(255);
        
        -- Drop global SKU uniqueness constraint (multi-tenant and multi-variant defect)
        ALTER TABLE products DROP CONSTRAINT IF EXISTS products_sku_key;
        ALTER TABLE products ALTER COLUMN sku DROP NOT NULL;
        ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_title VARCHAR(255);
        ALTER TABLE product_cost_history ALTER COLUMN sku DROP NOT NULL;
        ALTER TABLE product_cost_history ADD COLUMN IF NOT EXISTS product_gst_slab DOUBLE PRECISION;
        ALTER TABLE product_cost_history DROP CONSTRAINT IF EXISTS chk_pch_product_gst_slab;
        ALTER TABLE product_cost_history ADD CONSTRAINT chk_pch_product_gst_slab CHECK (product_gst_slab IS NULL OR (product_gst_slab >= 0.0 AND product_gst_slab <= 1.0));

        -- Update GST check constraint to allow all valid rates from 0% to 100%
        ALTER TABLE products DROP CONSTRAINT IF EXISTS chk_product_gst_slab;
        ALTER TABLE products ADD CONSTRAINT chk_product_gst_slab CHECK (product_gst_slab IS NULL OR (product_gst_slab >= 0.0 AND product_gst_slab <= 1.0));

        CREATE INDEX IF NOT EXISTS idx_products_tenant_status ON products(tenant_id, status);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_products_tenant_variant ON products(tenant_id, variant_id) WHERE variant_id IS NOT NULL AND variant_id != '';
        CREATE INDEX IF NOT EXISTS idx_products_tenant_sku ON products(tenant_id, sku);
      EXCEPTION
        WHEN OTHERS THEN NULL;
      END $$;
    `);

    // Ensure Unique Index & Constraint for Postgres product_delivery_rates
    try {
      await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_prod_del_rate_tenant_sku_mode 
        ON product_delivery_rates (tenant_id, sku, payment_mode);
      `);
      await client.query(`
        DO $$
        BEGIN
          -- Drop legacy single-mode constraints that block COD + Prepaid coexistence for same SKU
          ALTER TABLE product_delivery_rates DROP CONSTRAINT IF EXISTS uq_tenant_sku_delivery;
          ALTER TABLE product_delivery_rates DROP CONSTRAINT IF EXISTS product_delivery_rates_tenant_id_sku_key;
          DROP INDEX IF EXISTS idx_product_delivery_rates_tenant_sku;
          DROP INDEX IF EXISTS uq_tenant_sku_delivery;

          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'uq_tenant_sku_mode_delivery'
          ) THEN
            ALTER TABLE product_delivery_rates 
            ADD CONSTRAINT uq_tenant_sku_mode_delivery UNIQUE (tenant_id, sku, payment_mode);
          END IF;
        EXCEPTION WHEN duplicate_table OR duplicate_object THEN
          NULL;
        WHEN OTHERS THEN
          NULL;
        END $$;
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS monthly_delivery_rate_snapshots (
          id VARCHAR(255) PRIMARY KEY,
          tenant_id VARCHAR(255) NOT NULL,
          month VARCHAR(20) NOT NULL,
          sku VARCHAR(255) NOT NULL,
          payment_mode VARCHAR(50) NOT NULL DEFAULT 'COD',
          placed_orders INTEGER NOT NULL DEFAULT 0,
          delivered_orders INTEGER NOT NULL DEFAULT 0,
          final_rto_orders INTEGER NOT NULL DEFAULT 0,
          unresolved_orders INTEGER NOT NULL DEFAULT 0,
          observed_delivery_rate DOUBLE PRECISION,
          final_delivery_rate DOUBLE PRECISION NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'OPEN',
          frozen_at TIMESTAMPTZ,
          version INTEGER NOT NULL DEFAULT 1,
          provenance TEXT DEFAULT 'AUTOMATIC_FREEZE',
          notes TEXT DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_del_snapshots_tenant_month_sku_mode_ver
        ON monthly_delivery_rate_snapshots (tenant_id, month, sku, payment_mode, version);

        CREATE INDEX IF NOT EXISTS idx_monthly_del_snapshots_lookup
        ON monthly_delivery_rate_snapshots (tenant_id, month, sku, payment_mode);

        -- Multi-tenant dynamic integration credentials & metadata
        ALTER TABLE tenant_connections ADD COLUMN IF NOT EXISTS auth_type VARCHAR(50) DEFAULT 'direct_api';
        ALTER TABLE tenant_connections ADD COLUMN IF NOT EXISTS account_identifier VARCHAR(255);

        -- Self-serve signup & workspace metadata
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(50) DEFAULT 'google';
        ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;
        ALTER TABLE tenant_connections ADD COLUMN IF NOT EXISTS account_name VARCHAR(255);
        ALTER TABLE tenant_connections ADD COLUMN IF NOT EXISTS credentials_encrypted TEXT;
        ALTER TABLE tenant_connections ADD COLUMN IF NOT EXISTS config_json TEXT;
        CREATE INDEX IF NOT EXISTS idx_tenant_conn_lookup ON tenant_connections(tenant_id, provider);
        CREATE INDEX IF NOT EXISTS idx_tenant_conn_status ON tenant_connections(tenant_id, status);
      `);
    } catch (migErr) {
      console.warn('[Postgres Migration] product_delivery_rates constraint notice:', migErr.message);
    }

    await client.query('ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS fulfillment_tracking TEXT');
    await client.query('ALTER TABLE products ADD COLUMN IF NOT EXISTS shopify_product_url TEXT');
    await client.query('ALTER TABLE meta_insights ADD COLUMN IF NOT EXISTS verified_product_id TEXT');
    if (clientTestDatabase) {
      // Check the report schema before marking this isolated bootstrap complete.
      await client.query(`
        SELECT tenant_id, variant_title FROM products LIMIT 0;
        SELECT tenant_id, channel_order_id, had_ndr FROM shiprocket_ledger LIMIT 0;
        SELECT tenant_id FROM shopify_orders LIMIT 0;
        SELECT tenant_id, ad_account_id FROM meta_insights LIMIT 0;
        SELECT tenant_id, product_gst_slab FROM product_cost_history LIMIT 0;
        SELECT tenant_id FROM monthly_delivery_rate_snapshots LIMIT 0;
        CREATE TABLE looma_client_test.schema_v1 (installed_at timestamptz DEFAULT now());
        CREATE TABLE looma_client_test.schema_v2 (installed_at timestamptz DEFAULT now());
        CREATE TABLE looma_client_test.schema_v3 (installed_at timestamptz DEFAULT now());
        CREATE TABLE looma_client_test.schema_v4 (installed_at timestamptz DEFAULT now());
        CREATE TABLE looma_client_test.schema_v5 (installed_at timestamptz DEFAULT now());
        COMMIT;
      `);
      return;
    }

    const defaultSettings = {
      mcp_endpoint: 'https://mcp.viasocket.com/mcp/6a732d3b71c941d8f236417a-161998',
      shopify_store: 'buddhaji.myshopify.com',
      default_shipping_cost: '63',
      default_ad_tax_rate: '0.18',
      default_pg_fee_rate: '0.02',
      default_pg_tax_rate: '0.18',
      default_magic_checkout_rate: '0.0065',
      default_channel: 'CUSTOM',
      delivery_auto_min_terminal_orders: '10',
      manual_default_cod_delivery_rate: '0.50',
      manual_default_prepaid_delivery_rate: '1.00',
      fallback_cod_delivery_rate: '0.50',
      fallback_prepaid_delivery_rate: '1.00'
    };

    for (const [key, value] of Object.entries(defaultSettings)) {
      await client.query(
        `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
        [key, value]
      );
    }

    // Reset non-canonical magic checkout rate to canonical 0.0065
    await client.query(
      `UPDATE settings SET value = '0.0065' WHERE (key = 'magic_checkout_fee_rate' OR key = 'default_magic_checkout_rate') AND value = '0.015'`
    );

    // 1. Reconcile 4 legacy/generated identifiers to canonical Shopify SKUs without creating duplicates
    const legacySkuMappings = [
      { legacySku: 'SKU-9204082704641', canonicalSku: 'S5000', canonicalName: 'Resistance Tube Kit' },
      { legacySku: 'SKU-9021515170049', canonicalSku: 'S494', canonicalName: 'Eagle Claw / Hand Grip Gripper' },
      { legacySku: 'SKU-9019347009793', canonicalSku: 'S537', canonicalName: 'Mini Body Massage Gun' },
      { legacySku: 'SKU-9020062957825', canonicalSku: 'S107', canonicalName: '12-in-1 Nail Clipper Set' }
    ];

    for (const { legacySku, canonicalSku, canonicalName } of legacySkuMappings) {
      try {
        const canonicalProdRes = await client.query('SELECT * FROM products WHERE UPPER(sku) = UPPER($1)', [canonicalSku]);
        const legacyProdRes = await client.query('SELECT * FROM products WHERE UPPER(sku) = UPPER($1)', [legacySku]);
        const canonicalProd = canonicalProdRes.rows[0];
        const legacyProd = legacyProdRes.rows[0];

        if (legacyProd) {
          if (canonicalProd) {
            // Re-point orders, shipments, and meta attribution to canonical product
            await client.query('UPDATE shopify_orders SET sku = $1, product_id = $2 WHERE UPPER(sku) = UPPER($3)', [canonicalSku, canonicalProd.id, legacySku]);
            await client.query('UPDATE shiprocket_ledger SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
            await client.query('UPDATE meta_insights SET attributed_product_id = $1 WHERE attributed_product_id = $2', [canonicalProd.id, legacyProd.id]);
            await client.query('DELETE FROM products WHERE id = $1', [legacyProd.id]);
          } else {
            // Rename legacy product directly
            await client.query('UPDATE products SET sku = $1, name = COALESCE(NULLIF($2, \'\'), name) WHERE id = $3', [canonicalSku, canonicalName, legacyProd.id]);
            await client.query('UPDATE shopify_orders SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
            await client.query('UPDATE shiprocket_ledger SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
          }
        } else {
          // Re-point orders/ledger just in case
          if (canonicalProd) {
            await client.query('UPDATE shopify_orders SET sku = $1, product_id = $2 WHERE UPPER(sku) = UPPER($3)', [canonicalSku, canonicalProd.id, legacySku]);
            await client.query('UPDATE shiprocket_ledger SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
          } else {
            await client.query('UPDATE shopify_orders SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
            await client.query('UPDATE shiprocket_ledger SET sku = $1 WHERE UPPER(sku) = UPPER($2)', [canonicalSku, legacySku]);
          }
        }
      } catch (err) {
        console.warn(`SKU reconciliation warning for ${legacySku} -> ${canonicalSku}:`, err.message);
      }
    }

    // 2. Configure active products with exact COGS, GST 5% (0.05), packaging_cost = 0, and driver-SKU meta_rules
    const activeProductConfigs = [
      { sku: 'S429', cogs: 106, name: 'Mesh Nebulizer', metaRules: '[]' },
      { sku: 'S256', cogs: 248, name: 'Gyro Ball', metaRules: '[]' },
      { sku: 'S533', cogs: 103, name: 'Yoga Pedal Puller', metaRules: '[]' },
      { sku: 'S336', cogs: 128, name: 'Migraine Relief Cap', metaRules: '[]' },
      { sku: 'S561', cogs: 148, name: 'Thigh Exercise Equipment LED', metaRules: '[]' },
      { sku: 'S5000', cogs: 200, name: 'Resistance Tube Kit', metaRules: '[]' },
      { sku: 'S494', cogs: 93, name: 'Eagle Claw / Hand Grip Gripper', metaRules: '[]' },
      { sku: 'S537', cogs: 338, name: 'Mini Body Massage Gun', metaRules: '[]' },
      { sku: 'S107', cogs: 178, name: '12-in-1 Nail Clipper Set', metaRules: '[]' },
      { sku: 'S556', cogs: 718, name: 'Green Hand Massager', metaRules: '[]' }
    ];

    for (const { sku, cogs, name, metaRules } of activeProductConfigs) {
      try {
        const prodCheck = await client.query(
          `SELECT * FROM products WHERE UPPER(sku) = UPPER($1) OR id = $2`,
          [sku, `prod_${sku.toLowerCase()}`]
        );
        if (prodCheck.rows.length > 0) {
          await client.query(
            `UPDATE products 
             SET landed_cogs = COALESCE(landed_cogs, $1), 
                 sourcing_cost = COALESCE(sourcing_cost, $1), 
                 packaging_cost = COALESCE(packaging_cost, 0.0), 
                 product_gst_slab = COALESCE(product_gst_slab, 0.05),
                 meta_rules = CASE 
                   WHEN meta_rules IS NOT NULL AND meta_rules != '[]' AND meta_rules != '' THEN meta_rules 
                   ELSE $3 
                 END
             WHERE UPPER(sku) = UPPER($2)`,
            [cogs, sku, metaRules]
          );
        } else {
          await client.query(
            `INSERT INTO products 
             (id, name, sku, sourcing_cost, packaging_cost, landed_cogs, cod_price, prepaid_price, cod_del_rate, prepaid_del_rate, product_gst_slab, pg_fee_rate, magic_checkout_fee_rate, meta_rules)
             VALUES ($1, $2, $3, $4, 0.0, $4, 1299.0, 1199.0, 70.0, 100.0, 0.05, 0.02, 0.0065, $5)`,
            [`prod_${sku.toLowerCase()}`, name, sku, cogs, metaRules]
          );
        }

        // Seed initial cost version in product_cost_history if not present
        const chRes = await client.query(
          `SELECT COUNT(*) as count FROM product_cost_history WHERE UPPER(sku) = UPPER($1)`,
          [sku]
        );
        if (parseInt(chRes.rows[0]?.count || '0', 10) === 0) {
          const versionId = `cost_${sku.toLowerCase()}_initial_v1`;
          await client.query(
            `INSERT INTO product_cost_history 
             (id, product_id, sku, landed_cogs, sourcing_cost, effective_from, effective_to, note, source_reference)
             VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)`,
            [
              versionId,
              `prod_${sku.toLowerCase()}`,
              sku,
              cogs,
              cogs,
              '1970-01-01T00:00:00.000Z',
              'Initial verified historical baseline (packaging included)',
              'INITIAL_MIGRATION'
            ]
          );
        }
      } catch (err) {
        console.warn(`Product financial configuration warning for ${sku}:`, err.message);
      }
    }

    // Reconcile shiprocket_ledger SKU with genuine shopify_orders SKU
    try {
      await client.query(`
        UPDATE shiprocket_ledger
        SET sku = sub.sku
        FROM (
          SELECT DISTINCT ON (so.shopify_order_id)
            REPLACE(REPLACE(so.shopify_order_id, '#', ''), ' ', '') as norm_order_id,
            so.sku
          FROM shopify_orders so
          WHERE so.sku IS NOT NULL AND so.sku != ''
        ) sub
        WHERE (REPLACE(REPLACE(shiprocket_ledger.order_id, '#', ''), ' ', '') = sub.norm_order_id
            OR REPLACE(REPLACE(shiprocket_ledger.channel_order_id, '#', ''), ' ', '') = sub.norm_order_id)
          AND (shiprocket_ledger.sku IS NULL OR shiprocket_ledger.sku = '' OR shiprocket_ledger.sku = 'S256' OR shiprocket_ledger.sku = 'DEFAULT_SKU' OR shiprocket_ledger.sku != sub.sku);
      `);
    } catch (e) {
      console.warn('Fulfillment ledger SKU reconciliation warning:', e.message);
    }
  } catch (error) {
    if (clientTestDatabase) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function saveDb() {
  if (isPostgres || !sqliteDb) return;
  try {
    const data = sqliteDb.export();
    const buffer = Buffer.from(data);
    const activePath = resolveDbPath();
    fs.writeFileSync(activePath, buffer);
    if (activePath !== path.resolve(dbDir, 'tracker.sqlite')) {
      fs.writeFileSync(path.resolve(dbDir, 'tracker.sqlite'), buffer);
    }
  } catch (e) {
    // Ignore in read-only environments
  }
}

/**
 * Normalizes SQL queries and parameter placeholders between SQLite (?) and Postgres ($1, $2, ...)
 */
function normalizeQuery(sql) {
  if (!isPostgres) return sql;

  let paramIndex = 1;
  let normalizedSql = sql.replace(/\?/g, () => `$${paramIndex++}`);

  // Translate SQLite datetime('now') to PostgreSQL NOW()
  normalizedSql = normalizedSql.replace(/datetime\(\s*'now'\s*\)/gi, 'NOW()');

  // Handle SQLite INSERT OR REPLACE for PostgreSQL with regex matching
  if (/INSERT\s+OR\s+REPLACE\s+INTO\s+settings/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+settings/i, 'INSERT INTO settings');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ' ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value';
    }
  } else if (/INSERT\s+OR\s+REPLACE\s+INTO\s+shopify_orders/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+shopify_orders/i, 'INSERT INTO shopify_orders');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ` ON CONFLICT (id) DO UPDATE SET 
        shopify_order_id = EXCLUDED.shopify_order_id,
        date = EXCLUDED.date,
        sku = EXCLUDED.sku,
        product_id = EXCLUDED.product_id,
        product_name = EXCLUDED.product_name,
        payment_gateway = EXCLUDED.payment_gateway,
        total_gmv = EXCLUDED.total_gmv,
        subtotal_price = EXCLUDED.subtotal_price,
        total_tax = EXCLUDED.total_tax,
        financial_status = EXCLUDED.financial_status,
        fulfillment_status = EXCLUDED.fulfillment_status,
        customer_city = EXCLUDED.customer_city,
        customer_state = EXCLUDED.customer_state,
        cancelled_at = EXCLUDED.cancelled_at,
        cancel_reason = EXCLUDED.cancel_reason,
        created_at = EXCLUDED.created_at`;
    }
  } else if (/INSERT\s+OR\s+REPLACE\s+INTO\s+shiprocket_ledger/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+shiprocket_ledger/i, 'INSERT INTO shiprocket_ledger');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ` ON CONFLICT (id) DO UPDATE SET
        awb_code = EXCLUDED.awb_code,
        order_id = EXCLUDED.order_id,
        sku = EXCLUDED.sku,
        payment_mode = EXCLUDED.payment_mode,
        order_date = EXCLUDED.order_date,
        status = EXCLUDED.status,
        forward_freight = EXCLUDED.forward_freight,
        rto_freight = EXCLUDED.rto_freight,
        weight_discrepancy = EXCLUDED.weight_discrepancy,
        cod_charges = EXCLUDED.cod_charges,
        gst_deducted = EXCLUDED.gst_deducted,
        total_deductions = EXCLUDED.total_deductions,
        awb_assign_date = COALESCE(EXCLUDED.awb_assign_date, shiprocket_ledger.awb_assign_date),
        pickup_scheduled_date = COALESCE(EXCLUDED.pickup_scheduled_date, shiprocket_ledger.pickup_scheduled_date),
        updated_at = EXCLUDED.updated_at`;
    }
  } else if (/INSERT\s+OR\s+REPLACE\s+INTO\s+meta_insights/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+meta_insights/i, 'INSERT INTO meta_insights');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ` ON CONFLICT (id) DO UPDATE SET
        date = EXCLUDED.date,
        campaign_id = EXCLUDED.campaign_id,
        campaign_name = EXCLUDED.campaign_name,
        adset_id = EXCLUDED.adset_id,
        adset_name = EXCLUDED.adset_name,
        ad_id = EXCLUDED.ad_id,
        ad_name = EXCLUDED.ad_name,
        spend_base = EXCLUDED.spend_base,
        impressions = EXCLUDED.impressions,
        clicks = EXCLUDED.clicks,
        purchases = EXCLUDED.purchases,
        attributed_product_id = COALESCE(meta_insights.attributed_product_id, EXCLUDED.attributed_product_id)`;
    }
  } else if (/INSERT\s+OR\s+REPLACE\s+INTO\s+shiprocket_passbook/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+shiprocket_passbook/i, 'INSERT INTO shiprocket_passbook');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ` ON CONFLICT (id) DO UPDATE SET
        transaction_date = EXCLUDED.transaction_date,
        transaction_type = EXCLUDED.transaction_type,
        transaction_description = EXCLUDED.transaction_description,
        category = EXCLUDED.category,
        is_shipment_related = EXCLUDED.is_shipment_related,
        amount = EXCLUDED.amount,
        net_amount = EXCLUDED.net_amount,
        order_id = EXCLUDED.order_id,
        channel_order_id = EXCLUDED.channel_order_id,
        shipment_id = EXCLUDED.shipment_id,
        awb_code = EXCLUDED.awb_code,
        courier_name = EXCLUDED.courier_name,
        service = EXCLUDED.service,
        pickup_location = EXCLUDED.pickup_location,
        pickup_location_id = EXCLUDED.pickup_location_id,
        wallet_balance = EXCLUDED.wallet_balance,
        updated_at = NOW()`;
    }
  } else if (/INSERT\s+OR\s+REPLACE\s+INTO\s+products/i.test(normalizedSql)) {
    normalizedSql = normalizedSql.replace(/INSERT\s+OR\s+REPLACE\s+INTO\s+products/i, 'INSERT INTO products');
    if (!normalizedSql.includes('ON CONFLICT')) {
      normalizedSql += ` ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        shopify_product_id = EXCLUDED.shopify_product_id,
        variant_id = EXCLUDED.variant_id,
        cod_price = EXCLUDED.cod_price,
        prepaid_price = EXCLUDED.prepaid_price,
        cod_del_rate = COALESCE(products.cod_del_rate, EXCLUDED.cod_del_rate),
        prepaid_del_rate = COALESCE(products.prepaid_del_rate, EXCLUDED.prepaid_del_rate),
        sourcing_cost = COALESCE(products.sourcing_cost, EXCLUDED.sourcing_cost),
        landed_cogs = COALESCE(products.landed_cogs, EXCLUDED.landed_cogs),
        product_gst_slab = COALESCE(products.product_gst_slab, EXCLUDED.product_gst_slab),
        meta_rules = COALESCE(products.meta_rules, EXCLUDED.meta_rules)`;
    }
  }

  return normalizedSql;
}

/**
 * Universal Query All (Array of objects)
 */
export function queryAll(sql, params = []) {
  if (isPostgres && pgPool) {
    throw new Error('Please use async queryAllAsync in Postgres mode or getDb()');
  }

  if (!sqliteDb) throw new Error('Database not initialized');
  const stmt = sqliteDb.prepare(sql);
  if (params && params.length) {
    stmt.bind(params);
  }
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

/**
 * Async Query All (Works with both PostgreSQL and SQLite)
 */
export async function queryAllAsync(sql, params = []) {
  await getDb();

  if (isPostgres && pgPool) {
    const normSql = normalizeQuery(sql);
    const res = await pgPool.query(normSql, params);
    return res.rows;
  }

  return queryAll(sql, params);
}

/**
 * Universal Query One
 */
export function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Async Query One
 */
export async function queryOneAsync(sql, params = []) {
  const rows = await queryAllAsync(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Universal Execute
 */
export function execute(sql, params = []) {
  if (isPostgres && pgPool) {
    throw new Error('Please use async executeAsync in Postgres mode');
  }

  if (!sqliteDb) throw new Error('Database not initialized');
  sqliteDb.run(sql, params);
  saveDb();
}

/**
 * Async Execute (Works with both PostgreSQL and SQLite)
 */
export async function executeAsync(sql, params = []) {
  await getDb();

  if (isPostgres && pgPool) {
    const normSql = normalizeQuery(sql);
    await pgPool.query(normSql, params);
    return;
  }

  execute(sql, params);
}
export const runAsync = executeAsync;

export async function executeTransaction(statements) {
  const db = await getDb();

  if (!isPostgres) {
    db.run('BEGIN');
    try {
      for (const { sql, params } of statements) db.run(sql, params);
      db.run('COMMIT');
    } catch (error) {
      db.run('ROLLBACK');
      throw error;
    }
    saveDb();
    return;
  }

  const client = await db.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    for (const { sql, params } of statements) await client.query(normalizeQuery(sql), params);
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (err) {
      rollbackError = err;
    }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}

/**
 * High-performance multi-row batch upsert helper.
 * On PostgreSQL, executes 1 multi-row INSERT ... ON CONFLICT query per chunk (up to 200 rows).
 * On SQLite (tests/offline), executes row-by-row inside a single transaction-like loop.
 */
export async function batchUpsertAsync({
  table,
  columns,
  rows,
  conflictTarget = 'id',
  updateClauses,
  chunkSize = 200
}) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  await getDb();

  if (isPostgres && pgPool) {
    const colList = columns.join(', ');
    const updateSql = updateClauses.join(', ');
    const conflictIdx = Math.max(0, columns.indexOf(conflictTarget));
    for (let i = 0; i < rows.length; i += chunkSize) {
      // Deduplicate within chunk by conflictTarget so PostgreSQL ON CONFLICT never hits the same key twice in one statement
      const dedupMap = new Map();
      for (const row of rows.slice(i, i + chunkSize)) {
        dedupMap.set(row[conflictIdx], row);
      }
      const chunk = Array.from(dedupMap.values());
      const values = [];
      const valueGroups = [];
      let p = 1;
      for (const row of chunk) {
        const placeholders = [];
        for (let j = 0; j < columns.length; j++) {
          values.push(row[j]);
          placeholders.push(`$${p++}`);
        }
        valueGroups.push(`(${placeholders.join(', ')})`);
      }
      const sql = `INSERT INTO ${table} (${colList}) VALUES ${valueGroups.join(', ')} ON CONFLICT (${conflictTarget}) DO UPDATE SET ${updateSql}`;
      await pgPool.query(sql, values);
    }
    return;
  }

  const placeholders = columns.map(() => '?').join(', ');
  const singleSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT (${conflictTarget}) DO UPDATE SET ${updateClauses.join(', ')}`;
  for (const row of rows) {
    execute(singleSql, row);
  }
}

let initPromise = null;

/**
 * Returns the active database instance (Postgres Pool or SQLite instance)
 */
export async function getDb() {
  if (isInitialized) {
    return isPostgres ? pgPool : sqliteDb;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const rawPg = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    const pgConnectionString = (rawPg && (rawPg.startsWith('postgres://') || rawPg.startsWith('postgresql://')))
      ? rawPg.replace(/^["']|["']$/g, '').trim()
      : null;

    const pgHost = process.env.PGHOST || process.env.POSTGRES_HOST;

    if (pgConnectionString || pgHost) {
      isPostgres = true;
      const isLocalHost = Boolean(
        (pgConnectionString && (pgConnectionString.includes('localhost') || pgConnectionString.includes('127.0.0.1') || pgConnectionString.includes('sslmode=disable'))) ||
        (pgHost === 'localhost' || pgHost === '127.0.0.1')
      );

      const sslConfig = isLocalHost ? false : { rejectUnauthorized: false };

      const isDev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
      if (isDev) {
        if (isLocalHost) {
          console.log('Database: LOCAL PostgreSQL');
          console.log('Host: localhost:5432');
          console.log('Database: looma_dev');
        } else if (pgConnectionString && pgConnectionString.includes('neon.tech')) {
          console.warn('⚠️ WARNING: Local development is pointing to remote Neon PostgreSQL. Consider using local database (localhost:5432/looma_dev) for development.');
        }
      }

      if (pgConnectionString) {
        delete process.env.PGHOST;
        delete process.env.PGUSER;
        delete process.env.PGDATABASE;
        delete process.env.PGPASSWORD;
        delete process.env.PGPORT;
        delete process.env.PGHOST_UNPOOLED;
        delete process.env.POSTGRES_HOST;
        delete process.env.POSTGRES_USER;
        delete process.env.POSTGRES_DATABASE;
        delete process.env.POSTGRES_PASSWORD;

        pgPool = new Pool({
          connectionString: pgConnectionString,
          ...(clientTestDatabase && { options: '-c search_path=looma_client_test' }),
          ssl: sslConfig,
          max: process.env.VERCEL ? 3 : 15,
          idleTimeoutMillis: process.env.VERCEL ? 10000 : 30000,
          connectionTimeoutMillis: 10000
        });
      } else {
        pgPool = new Pool({
          host: pgHost,
          user: process.env.PGUSER || process.env.POSTGRES_USER,
          password: process.env.PGPASSWORD || process.env.POSTGRES_PASSWORD,
          database: process.env.PGDATABASE || process.env.POSTGRES_DATABASE,
          port: process.env.PGPORT ? parseInt(process.env.PGPORT, 10) : 5432,
          ssl: sslConfig,
          max: process.env.VERCEL ? 3 : 15,
          idleTimeoutMillis: process.env.VERCEL ? 10000 : 30000,
          connectionTimeoutMillis: 10000
        });
      }

      try {
        const reusedClientTestSchema = await initPostgresSchema(pgPool);
        isInitialized = true;
        if (!reusedClientTestSchema) await normalizeStoredDates();
        return pgPool;
      } catch (pgErr) {
        initPromise = null;
        if (pgPool) {
          try { await pgPool.end(); } catch (e) {}
          pgPool = null;
        }
        console.error('CRITICAL: PostgreSQL connection or schema initialization failed:', pgErr.message);
        throw new Error(`CRITICAL: PostgreSQL database initialization failed: ${pgErr.message}`);
      }
    }

    // SQLite Isolated Mode (Only when no Postgres connection or host is configured)
    isPostgres = false;
    const SQL = await initSqlJs();
    let buffer = null;

    if (fs.existsSync(dbPath)) {
      buffer = fs.readFileSync(dbPath);
      sqliteDb = new SQL.Database(buffer);
    } else {
      sqliteDb = new SQL.Database();
    }

    initSqliteSchema(sqliteDb);
    isInitialized = true;
    await normalizeStoredDates();
    return sqliteDb;
  })();
  return initPromise;
}


/**
 * Normalizes legacy human formatted dates in shiprocket_ledger to canonical ISO YYYY-MM-DD
 */
export async function normalizeStoredDates() {
  try {
    const rawRows = await queryAllAsync(`SELECT id, order_date FROM shiprocket_ledger WHERE order_date NOT LIKE '____-__-__'`);
    for (const r of rawRows) {
      const clean = normalizeRawDateToIso(r.order_date);
      if (clean && clean !== r.order_date) {
        await executeAsync('UPDATE shiprocket_ledger SET order_date = ? WHERE id = ?', [clean, r.id]);
      }
    }
  } catch (e) {
    // Non-blocking
  }
}

/**
 * Closes and drains database connection pools
 */
export async function closeDb() {
  if (pgPool) {
    try {
      await pgPool.end();
    } catch (e) {}
    pgPool = null;
    isInitialized = false;
  }
}


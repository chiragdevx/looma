import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Explicitly load root .env followed by server .env
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '.env') });

process.on('unhandledRejection', (reason) => {
  console.error('[Server Process] Unhandled Promise Rejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Server Process] Uncaught Exception:', err?.message || err);
});

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { getDb, queryOneAsync } from './db/database.js';
import { requireAuth } from './middleware/auth.js';
import productsRouter from './routes/products.js';
import trackingRouter from './routes/tracking.js';
import mcpRouter from './routes/mcp.js';
import settingsRouter from './routes/settings.js';
import ledgerRouter from './routes/ledger.js';
import attributionRouter from './routes/attribution.js';
import syncRouter from './routes/sync.js';
import shopifyRouter from './routes/shopify.js';
import authRouter from './routes/auth.js';
import intelligenceRouter from './routes/intelligence.js';
import manualCostsRouter from './routes/manualCosts.js';
import connectionsRouter from './routes/connections.js';
import dataHealthRouter from './routes/dataHealth.js';
import auditRouter from './routes/audit.js';
import costRulesRouter from './routes/costRules.js';
import teamRouter from './routes/team.js';
import aiRouter from './routes/ai.js';

const app = express();
const PORT = process.env.PORT || 5000;

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Configure CORS to permit credentials (cookies) from client origins
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5000',
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
  process.env.PRODUCTION_URL ? process.env.PRODUCTION_URL : null
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. server-to-server or same-origin)
    if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
      callback(null, true);
    } else {
      callback(null, true); // Permissive in preview/local
    }
  },
  credentials: true
}));

app.use(cookieParser());
app.use(express.json({ limit: '15mb' }));

// Public Authentication & Health Routes
app.use('/api/auth', authRouter);

app.get('/api/health', async (req, res) => {
  try {
    const rawPg = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    const hasPg = !!rawPg;
    
    const shopifyCount = await queryOneAsync('SELECT COUNT(*) as count FROM shopify_orders').catch(e => ({ count: 0, error: e.message }));
    const metaCount = await queryOneAsync('SELECT COUNT(*) as count FROM meta_insights').catch(e => ({ count: 0, error: e.message }));
    const shiprocketCount = await queryOneAsync('SELECT COUNT(*) as count FROM shiprocket_ledger').catch(e => ({ count: 0, error: e.message }));
    const productsCount = await queryOneAsync('SELECT COUNT(*) as count FROM products').catch(e => ({ count: 0, error: e.message }));
    const costHistoryCount = await queryOneAsync('SELECT COUNT(*) as count FROM product_cost_history').catch(e => ({ count: 0, error: e.message }));

    res.json({
      status: 'healthy',
      database: {
        mode: hasPg ? 'Neon PostgreSQL' : 'SQLite fallback',
        databaseUrlDetected: hasPg,
        postgresConnected: hasPg && !shopifyCount.error,
        sqliteFallback: !hasPg,
        error: shopifyCount.error || null
      },
      counts: {
        shopifyOrders: Number(shopifyCount.count) || 0,
        metaInsights: Number(metaCount.count) || 0,
        shiprocketLedger: Number(shiprocketCount.count) || 0,
        products: Number(productsCount.count) || 0,
        costHistory: Number(costHistoryCount.count) || 0
      }
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// Protected Business & Financial Routes
app.use('/api/products', requireAuth, productsRouter);
app.use('/api/tracking', requireAuth, trackingRouter);
app.use('/api/mcp', requireAuth, mcpRouter);
app.use('/api/settings', requireAuth, settingsRouter);
app.use('/api/ledger', requireAuth, ledgerRouter);
app.use('/api/pnl', requireAuth, ledgerRouter);
app.use('/api/attribution', requireAuth, attributionRouter);
app.use('/api/sync', requireAuth, syncRouter);
app.use('/api/shopify', requireAuth, shopifyRouter);
app.use('/api/intelligence', requireAuth, intelligenceRouter);
app.use('/api/manual-costs', requireAuth, manualCostsRouter);
app.use('/api/connections', requireAuth, connectionsRouter);
app.use('/api/data-health', requireAuth, dataHealthRouter);
app.use('/api/reconciliation', requireAuth, dataHealthRouter);
app.use('/api/cost-rules', requireAuth, costRulesRouter);
app.use('/api/team', teamRouter);
app.use('/api/audit', auditRouter);
app.use('/api/ai', requireAuth, aiRouter);

export async function initApp() {
  await getDb();
  return app;
}

// Auto-start server in standalone Node.js environment when run directly
const isMain = process.argv[1] && (
  fileURLToPath(import.meta.url).toLowerCase() === path.resolve(process.argv[1]).toLowerCase() ||
  process.argv[1].endsWith('server\\index.js') ||
  process.argv[1].endsWith('server/index.js')
);

if (isMain && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`P&L Intelligence Server running on port ${PORT}`);
    console.log(`API URL: http://localhost:${PORT}/api`);
  });

  initApp().catch(err => {
    console.warn('[Database] Initial connection attempt deferred or recovering:', err.message);
  });
}

export default app;

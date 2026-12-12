import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: './.env' });

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function main() {
  console.log('--- LAUNCHING HEADLESS BROWSER AUDIT OF ALL LOOMA VIEWS ---');

  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });

  const consoleLogs = [];
  const pageErrors = [];

  page.on('console', msg => {
    const text = msg.text();
    const type = msg.type();
    if (type === 'error') {
      consoleLogs.push({ type: 'CONSOLE_ERROR', text });
      console.log('🔴 Browser Console Error:', text);
    } else if (type === 'warn' && !text.includes('Fast Refresh') && !text.includes('React Router')) {
      consoleLogs.push({ type: 'CONSOLE_WARN', text });
    }
  });

  page.on('pageerror', err => {
    pageErrors.push(err.message);
    console.log('💥 Page Uncaught Error:', err.message);
  });

  // Login via dev-login API to get cookie
  const loginRes = await fetch('http://localhost:5000/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@buddhaji.com', role: 'admin', tenants: ['buddhaji'] })
  });
  const setCookie = loginRes.headers.get('set-cookie');
  const tokenMatch = setCookie.match(/looma_session=([^;]+)/);
  const token = tokenMatch ? tokenMatch[1] : '';

  await page.setCookie({
    name: 'looma_session',
    value: token,
    domain: 'localhost',
    path: '/'
  });

  const views = [
    { name: 'Overview / Command Center', url: 'http://localhost:3000/overview' },
    { name: 'P&L Intelligence', url: 'http://localhost:3000/pnl' },
    { name: 'Products & Costs', url: 'http://localhost:3000/products' },
    { name: 'Delivery Rates Engine', url: 'http://localhost:3000/delivery-rates' },
    { name: 'Channels Hub (Shopify)', url: 'http://localhost:3000/channels' },
    { name: 'Channels Hub (Shiprocket)', url: 'http://localhost:3000/shiprocket' },
    { name: 'Channels Hub (Meta Ads)', url: 'http://localhost:3000/marketing' },
    { name: 'Data Health & Reconciliation', url: 'http://localhost:3000/data-health' },
    { name: 'Operating Costs Ledger', url: 'http://localhost:3000/costs' },
    { name: 'Connections Hub', url: 'http://localhost:3000/connections' },
    { name: 'System Settings', url: 'http://localhost:3000/settings' }
  ];

  const results = [];

  for (const v of views) {
    console.log(`\nNavigating to ${v.name} (${v.url})...`);
    const initialErrCount = pageErrors.length + consoleLogs.filter(l => l.type === 'CONSOLE_ERROR').length;
    try {
      await page.goto(v.url, { waitUntil: 'networkidle2', timeout: 20000 });
      await new Promise(r => setTimeout(r, 2000));

      const title = await page.title();
      const currentUrl = page.url();
      const content = await page.content();
      const hasErrorBanner = content.includes('Something went wrong') || content.includes('This section could not be loaded') || content.includes('Application Error') || content.includes('ErrorBoundary');

      const newErrors = pageErrors.length + consoleLogs.filter(l => l.type === 'CONSOLE_ERROR').length - initialErrCount;

      results.push({
        name: v.name,
        targetUrl: v.url,
        finalUrl: currentUrl,
        hasErrorBanner,
        newErrors,
        status: (!hasErrorBanner && newErrors === 0) ? 'PASS' : 'WARN_OR_FAIL'
      });
      console.log(`  Result for ${v.name}: ${!hasErrorBanner && newErrors === 0 ? '✓ CLEAN' : '⚠ ISSUES DETECTED'}`);
      console.log(`  Final URL: ${currentUrl}`);
      if (hasErrorBanner) console.log('  ⚠️ Error boundary or error banner detected in DOM!');
    } catch (err) {
      results.push({
        name: v.name,
        targetUrl: v.url,
        error: err.message,
        status: 'EXCEPTION'
      });
      console.log(`  ❌ Exception loading ${v.name}:`, err.message);
    }
  }

  await browser.close();

  console.log('\n================ BROWSER AUDIT SUMMARY ================');
  console.table(results);

  const realErrors = consoleLogs.filter(l => l.type === 'CONSOLE_ERROR' && !l.text.includes('GSI_LOGGER') && !l.text.includes('favicon'));
  if (realErrors.length > 0) {
    console.log('\nReal Console Errors Captured:');
    console.table(realErrors);
  }
  if (pageErrors.length > 0) {
    console.log('\nAll Uncaught Page Errors:');
    console.log(pageErrors);
  }
}

main().catch(console.error);

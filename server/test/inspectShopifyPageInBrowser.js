import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function runBrowserInspection() {
  console.log('Launching browser at:', EDGE_PATH);
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000 });

    const token = jwt.sign({
      id: 'usr_shopify_audit',
      email: 'admin@buddhaji.com',
      name: 'Admin',
      role: 'admin',
      tenants: ['buddhaji'],
      activeTenantId: 'buddhaji'
    }, getSessionSecret(), { expiresIn: '1h' });

    await page.setCookie({
      name: COOKIE_NAME,
      value: token,
      domain: 'localhost',
      path: '/'
    });

    page.on('console', msg => {
      console.log(`[BROWSER ${msg.type().toUpperCase()}]:`, msg.text());
    });

    page.on('pageerror', err => {
      console.error('💥 UNCAUGHT PAGE ERROR:', err.stack || err.message);
    });

    page.on('requestfailed', req => {
      console.error(`❌ FAILED REQUEST: ${req.method()} ${req.url()} - ${req.failure()?.errorText}`);
    });

    console.log('Navigating to http://localhost:3000/shopify ...');
    const response = await page.goto('http://localhost:3000/shopify', { waitUntil: 'networkidle2', timeout: 30000 });
    console.log('Page response status:', response.status());

    await new Promise(r => setTimeout(r, 3000));

    const pageContent = await page.evaluate(() => {
      return {
        title: document.title,
        heading: document.querySelector('h1, h2')?.innerText,
        bodyTextSnippet: document.body.innerText.slice(0, 1000),
        hasError: Boolean(document.querySelector('.bg-rose-50') || document.body.innerText.includes('Unable to load')),
        cards: Array.from(document.querySelectorAll('.font-mono')).map(el => el.innerText.trim()).filter(Boolean).slice(0, 20)
      };
    });

    console.log('Page content inspect:', pageContent);
  } finally {
    await browser.close();
  }
}

runBrowserInspection().catch(console.error);

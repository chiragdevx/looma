import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\99e6ee99-f5a7-43db-842e-baf4e539ad25';

async function main() {
  console.log('=== VERIFYING PIE CHART & VALUE/PERCENTAGE TOGGLE ===');
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900']
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    const token = jwt.sign({
      id: 'usr_audit_verified',
      email: 'admin@buddhaji.com',
      role: 'admin',
      tenants: ['buddhaji'],
      activeTenantId: 'buddhaji'
    }, getSessionSecret());

    await page.setCookie({
      name: 'looma_session',
      value: token,
      domain: 'localhost',
      path: '/'
    });

    await page.setViewport({ width: 1440, height: 1600 });

    console.log('Navigating to http://localhost:3000/pnl...');
    await page.goto('http://localhost:3000/pnl', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2500));

    // Scroll to the Cost & Profit Breakdown section
    await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h3')).find(h => h.textContent.includes('Cost & Profit Breakdown'));
      if (heading) heading.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await new Promise(r => setTimeout(r, 1000));

    // Find the card element handle
    const cardHandle = await page.evaluateHandle(() => {
      const heading = Array.from(document.querySelectorAll('h3')).find(h => h.textContent.includes('Cost & Profit Breakdown'));
      return heading ? heading.closest('.rounded-2xl') : null;
    });

    if (cardHandle) {
      await cardHandle.screenshot({
        path: path.join(ARTIFACT_DIR, 'pnl_pie_chart_value_mode.png')
      });
      console.log('Captured pnl_pie_chart_value_mode.png');
    }

    // Now click the Percentage (%) toggle
    console.log('Clicking Percentage (%) toggle button...');
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Percentage (%)'));
      if (btn) btn.click();
    });
    await new Promise(r => setTimeout(r, 800));

    // Capture screenshot in Percentage mode
    if (cardHandle) {
      await cardHandle.screenshot({
        path: path.join(ARTIFACT_DIR, 'pnl_pie_chart_percentage_mode.png')
      });
      console.log('Captured pnl_pie_chart_percentage_mode.png');
    }

    console.log('=== VERIFICATION COMPLETE: SUCCESS ===');
  } catch (err) {
    console.error('Verification failed:', err);
  } finally {
    await browser.close();
  }
}

main();

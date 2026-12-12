import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\12d9c854-79be-4ff7-b649-e76e8bbd821c';

async function runPnLBrowserVerification() {
  console.log('=== VERIFYING PNL TOP KPI CARDS APPLE DESIGN & ZERO-TRUNCATION ===');
  if (!fs.existsSync(ARTIFACT_DIR)) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  }

  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900']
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

    console.log('Navigating to http://localhost:3000/pnl...');
    await page.goto('http://localhost:3000/pnl', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2500));

    // Helper to audit cards
    const auditKpiCards = async (viewName, themeName) => {
      console.log(`\n--- Auditing ${viewName} (${themeName}) ---`);
      const audit = await page.evaluate(() => {
        // Find the top KPI grid
        const cards = Array.from(document.querySelectorAll('.card-tactile'));
        const kpiCards = cards.slice(0, 6);

        const results = kpiCards.map((card, idx) => {
          const title = card.querySelector('span.text-xs')?.textContent.trim() || `Card ${idx}`;
          const valueEl = card.querySelector('.font-mono.tabular-nums');
          const valueText = valueEl ? valueEl.textContent.trim() : 'N/A';
          const subtitleEl = card.querySelector('div.border-t span.text-\\[11px\\]');
          const subtitleText = subtitleEl ? subtitleEl.textContent.trim() : 'N/A';

          // Check for ellipsis truncation in value or subtitle
          const hasEllipsisInValue = valueText.includes('...') || valueText.endsWith('.');
          const hasEllipsisInSubtitle = subtitleText.includes('...') || subtitleText.endsWith('..');

          // Check if text is overflowing its parent container
          let isValueOverflowing = false;
          if (valueEl) {
            isValueOverflowing = valueEl.scrollWidth > valueEl.clientWidth;
          }

          return {
            title,
            valueText,
            subtitleText,
            hasEllipsisInValue,
            hasEllipsisInSubtitle,
            isValueOverflowing,
            cardWidth: card.clientWidth
          };
        });

        return {
          cardCount: kpiCards.length,
          results
        };
      });

      console.log(`Audited ${audit.cardCount} cards:`);
      audit.results.forEach(r => {
        console.log(`  [${r.title}]: Value = "${r.valueText}" (Overflow: ${r.isValueOverflowing}), Subtitle = "${r.subtitleText}" (Width: ${r.cardWidth}px)`);
        if (r.hasEllipsisInSubtitle) {
          console.warn(`    WARNING: Subtitle has ellipsis: ${r.subtitleText}`);
        }
        if (r.isValueOverflowing) {
          console.error(`    ERROR: Value is overflowing!`);
        }
      });

      return audit;
    };

    // 1. Audit Dark Mode - Projected Model
    await page.evaluate(() => {
      const darkBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Dark');
      if (darkBtn) darkBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    await auditKpiCards('Projected Model', 'Dark Mode');
    const darkProjScreenshot = path.join(ARTIFACT_DIR, 'pnl_kpi_projected_dark.png');
    await page.screenshot({ path: darkProjScreenshot, fullPage: false });
    console.log(`Saved screenshot: ${darkProjScreenshot}`);

    // 2. Audit Light Mode - Projected Model
    await page.evaluate(() => {
      const lightBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Light');
      if (lightBtn) lightBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    await auditKpiCards('Projected Model', 'Light Mode');
    const lightProjScreenshot = path.join(ARTIFACT_DIR, 'pnl_kpi_projected_light.png');
    await page.screenshot({ path: lightProjScreenshot, fullPage: false });
    console.log(`Saved screenshot: ${lightProjScreenshot}`);

    // 3. Switch to Live Actuals tab
    console.log('\nSwitching to Live Actuals view...');
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const liveBtn = buttons.find(b => b.textContent.includes('Live Actuals'));
      if (liveBtn) liveBtn.click();
    });
    await new Promise(r => setTimeout(r, 1000));

    // 4. Audit Light Mode - Live Actuals
    await auditKpiCards('Live Actuals', 'Light Mode');
    const lightLiveScreenshot = path.join(ARTIFACT_DIR, 'pnl_kpi_live_light.png');
    await page.screenshot({ path: lightLiveScreenshot, fullPage: false });
    console.log(`Saved screenshot: ${lightLiveScreenshot}`);

    // 5. Switch to Dark Mode - Live Actuals
    await page.evaluate(() => {
      const darkBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Dark');
      if (darkBtn) darkBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    await auditKpiCards('Live Actuals', 'Dark Mode');
    const darkLiveScreenshot = path.join(ARTIFACT_DIR, 'pnl_kpi_live_dark.png');
    await page.screenshot({ path: darkLiveScreenshot, fullPage: false });
    console.log(`Saved screenshot: ${darkLiveScreenshot}`);

    console.log('\n=== ALL PNL AUDITS COMPLETED SUCCESSFULLY ===');
  } finally {
    await browser.close();
  }
}

runPnLBrowserVerification().catch(err => {
  console.error('PnL browser verification failed:', err);
  process.exit(1);
});

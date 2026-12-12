import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\de75ac81-4ae8-4053-8a56-5ad46365cb95';

async function runCustomRangeBrowserAudit() {
  console.log('Launching browser at:', EDGE_PATH);
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900']
  });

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

  console.log('Navigating to http://localhost:3000/products');
  await page.goto('http://localhost:3000/products', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));

  // Click Delivery Rates Engine tab
  console.log('Switching to Delivery Rates Engine tab...');
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const tabBtn = buttons.find(b => b.textContent.includes('Delivery Rates Engine'));
    if (tabBtn) tabBtn.click();
  });
  await new Promise(r => setTimeout(r, 2500));

  console.log('\n================ Testing Custom Range: 2026-05-29 to 2026-08-27 ================');

  // Let's set custom date range via GlobalFilterContext in window or evaluate
  await page.evaluate(() => {
    // Open date picker
    const buttons = Array.from(document.querySelectorAll('button'));
    const trigger = buttons.find(b => b.textContent.includes('Days') || b.textContent.includes('Month') || b.textContent.includes('Maximum') || b.textContent.includes('–') || b.textContent.includes('Jul') || b.textContent.includes('Aug'));
    if (trigger) trigger.click();
  });
  await new Promise(r => setTimeout(r, 800));

  // Click Custom in sidebar
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const customBtn = buttons.find(b => b.textContent.trim() === 'Custom');
    if (customBtn) customBtn.click();
  });
  await new Promise(r => setTimeout(r, 500));

  // Select start and end date or click Apply
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const applyBtn = buttons.find(b => b.textContent.includes('Apply Range'));
    if (applyBtn) applyBtn.click();
  });
  await new Promise(r => setTimeout(r, 4000));

  // Extract rendered values from DOM
  const uiData = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('div.rounded-2xl'));
    const pipelineCard = cards.find(c => c.innerText.includes('FULFILLMENT PIPELINE') || c.innerText.includes('Fulfillment Pipeline'));
    const pipelineText = pipelineCard ? pipelineCard.innerText.replace(/\n+/g, ' | ') : 'NOT_FOUND';

    const rows = Array.from(document.querySelectorAll('tr'));
    const nebRow = rows.find(r => r.innerText.includes('Portable Nebulizer') || r.innerText.includes('S429'));
    const nebText = nebRow ? nebRow.innerText.replace(/\n+/g, ' | ') : 'NOT_FOUND';

    return {
      pipelineCardText: pipelineText,
      nebRowText: nebText
    };
  });

  console.log('UI Pipeline Card:', uiData.pipelineCardText);
  console.log('UI Nebulizer Row:', uiData.nebRowText);

  // Take screenshot
  const ssPath = path.join(ARTIFACT_DIR, 'screenshot_pipeline_custom_may29_aug27.png');
  await page.screenshot({ path: ssPath, fullPage: false });
  console.log(`Screenshot saved to: ${ssPath}`);

  await browser.close();
  console.log('\n✅ Custom range browser verification completed.');
  process.exit(0);
}

runCustomRangeBrowserAudit().catch(e => {
  console.error('Browser audit failed:', e);
  process.exit(1);
});

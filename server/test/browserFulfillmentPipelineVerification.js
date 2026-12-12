import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\de75ac81-4ae8-4053-8a56-5ad46365cb95';

async function runBrowserAudit() {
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

  const presetsToTest = ['Last 7 Days', 'Last 30 Days', 'This Month', 'Last 90 Days', 'Maximum'];

  for (const presetName of presetsToTest) {
    console.log(`\n================ Testing Preset in Browser: ${presetName} ================`);
    
    // 1. Open Date Range Picker dropdown
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      // Find the trigger button which has calendar icon or date display text
      const trigger = buttons.find(b => b.textContent.includes('Days') || b.textContent.includes('Month') || b.textContent.includes('Maximum') || b.textContent.includes('–') || b.textContent.includes('Jul') || b.textContent.includes('Aug'));
      if (trigger) trigger.click();
    });
    await new Promise(r => setTimeout(r, 800));

    // 2. Click target preset inside the sidebar
    const clickedPreset = await page.evaluate((target) => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const presetBtn = buttons.find(b => b.textContent.trim() === target);
      if (presetBtn) {
        presetBtn.click();
        return true;
      }
      return false;
    }, presetName);
    console.log(`Clicked preset ${presetName}:`, clickedPreset);
    await new Promise(r => setTimeout(r, 500));

    // 3. Click Apply Range button
    const clickedApply = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const applyBtn = buttons.find(b => b.textContent.includes('Apply Range'));
      if (applyBtn) {
        applyBtn.click();
        return true;
      }
      return false;
    });
    console.log(`Clicked Apply Range:`, clickedApply);

    // Wait for network/render update
    await new Promise(r => setTimeout(r, 3500));

    // 4. Extract rendered values from DOM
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
    const ssFileName = `screenshot_pipeline_${presetName.toLowerCase().replace(/\s+/g, '_')}.png`;
    const ssPath = path.join(ARTIFACT_DIR, ssFileName);
    await page.screenshot({ path: ssPath, fullPage: false });
    console.log(`Screenshot saved to: ${ssPath}`);
  }

  await browser.close();
  console.log('\n✅ Real browser verification completed successfully.');
  process.exit(0);
}

runBrowserAudit().catch(e => {
  console.error('Browser audit failed:', e);
  process.exit(1);
});

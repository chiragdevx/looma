import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\17a7eb52-ad99-4213-8aab-a5d071886062';

async function runBrowserAudit() {
  console.log('Launching browser at:', EDGE_PATH);
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });

  // 1. Generate session token
  const token = jwt.sign({
    id: 'usr_audit_verified',
    email: 'admin@buddhaji.com',
    role: 'admin',
    tenants: ['buddhaji'],
    activeTenantId: 'buddhaji'
  }, getSessionSecret());

  // 2. Set cookies
  await page.setCookie({
    name: 'looma_session',
    value: token,
    domain: 'localhost',
    path: '/'
  });

  page.on('console', msg => {
    console.log(`[BROWSER ${msg.type().toUpperCase()}]:`, msg.text());
  });
  page.on('pageerror', err => {
    console.log('💥 UNCAUGHT PAGE ERROR:', err.stack || err.message);
  });

  console.log('Navigating to http://localhost:3000/');
  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));

  // Check if we need to click Sign In
  const hasDevLogin = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const devBtn = buttons.find(b => b.innerText.includes('Local Admin') || b.innerText.includes('Sign In'));
    if (devBtn) {
      devBtn.click();
      return true;
    }
    return false;
  });
  if (hasDevLogin) {
    console.log('Clicked Dev Login button, waiting for app to load...');
    await new Promise(r => setTimeout(r, 3000));
  }

  console.log('Navigating to http://localhost:3000/delivery-rates...');
  await page.goto('http://localhost:3000/delivery-rates', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 4000));

  const content = await page.content();
  console.log('Has ErrorBoundary error:', content.includes('This section could not be loaded'));

  // Helper function: select a date preset by key via DateRangePicker
  const selectDatePreset = async (presetKey, presetLabel) => {
    // Step 1: Open the date picker trigger button
    const openedDropdown = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      // The trigger button shows the current date label
      const dateBtn = buttons.find(b => {
        const t = b.innerText.trim();
        return /Last \d+ Days|This Month|Maximum|Custom|Today|Yesterday|All Time|Aug|Jul|Jun/i.test(t) && !b.innerText.includes('|');
      });
      if (dateBtn) {
        dateBtn.click();
        return `clicked: ${dateBtn.innerText.trim()}`;
      }
      return `not found. Available: ${buttons.map(b => b.innerText.trim()).filter(Boolean).slice(0, 10).join(' | ')}`;
    });
    console.log('Opened date dropdown:', openedDropdown);
    await new Promise(r => setTimeout(r, 700));

    // Step 2: Click the preset in the sidebar
    const clickedPreset = await page.evaluate((label) => {
      // Find the preset list buttons inside the dropdown
      const allButtons = Array.from(document.querySelectorAll('button'));
      const presetBtn = allButtons.find(b => b.innerText.trim() === label);
      if (presetBtn) {
        presetBtn.click();
        return `clicked: ${label}`;
      }
      return `not found "${label}". All buttons: ${allButtons.map(b => b.innerText.trim()).filter(Boolean).slice(0, 20).join(' | ')}`;
    }, presetLabel);
    console.log('Clicked preset:', clickedPreset);
    await new Promise(r => setTimeout(r, 500));

    // Step 3: Click "Apply Range" button
    const appliedRange = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const applyBtn = buttons.find(b => b.innerText.trim() === 'Apply Range');
      if (applyBtn) {
        applyBtn.click();
        return 'Apply Range clicked';
      }
      return `Apply not found. Buttons: ${buttons.map(b => b.innerText.trim()).filter(Boolean).slice(0, 20).join(' | ')}`;
    });
    console.log('Applied range:', appliedRange);

    // Wait for data to refresh
    await new Promise(r => setTimeout(r, 3000));
  };

  const presetsToTest = [
    { key: 'last_7d', label: 'Last 7 Days' },
    { key: 'last_30d', label: 'Last 30 Days' },
    { key: 'this_month', label: 'This Month' },
    { key: 'maximum', label: 'Maximum' }
  ];

  for (const preset of presetsToTest) {
    console.log(`\n================ Testing Preset: ${preset.label} ================`);
    await selectDatePreset(preset.key, preset.label);

    // Extract rendered values from DOM
    const uiData = await page.evaluate(() => {
      // Find NDR Recovery Card
      const allText = document.body.innerText;
      
      // Find cards with known patterns
      const cards = Array.from(document.querySelectorAll('.rounded-2xl, .rounded-xl')).map(c => {
        const t = c.innerText.replace(/\n+/g, ' | ');
        return t;
      }).filter(t => 
        t.includes('NDR RECOVERY') || 
        t.includes('Delivery Rate') || 
        t.includes('Pipeline') ||
        t.includes('Shipment')
      );

      // Check Nebulizer row
      const rows = Array.from(document.querySelectorAll('tr'));
      const nebRow = rows.find(r => r.innerText.includes('Portable Nebulizer') || r.innerText.includes('S429'));
      const nebText = nebRow ? nebRow.innerText.replace(/\n+/g, ' | ') : 'NOT_FOUND';

      // Find date label in header
      const allButtons = Array.from(document.querySelectorAll('button'));
      const dateBtnTexts = allButtons.map(b => b.innerText.trim()).filter(t => 
        /Last \d+ Days|This Month|Maximum|Custom|Aug|Jul|Jun/i.test(t) && !t.includes('|')
      );

      return {
        currentDateLabel: dateBtnTexts[0] || 'N/A',
        cards: cards.slice(0, 4),
        nebRowText: nebText
      };
    });

    console.log('Current date label in header:', uiData.currentDateLabel);
    console.log('Rendered Delivery Engine Cards:');
    uiData.cards.forEach((c, idx) => console.log(`  Card ${idx + 1}: ${c.slice(0, 200)}`));
    console.log('Rendered Nebulizer Row in Delivery Engine:');
    console.log(`  ${uiData.nebRowText.slice(0, 300)}`);

    // Take screenshot
    const ssFileName = `screenshot_${preset.label.toLowerCase().replace(/\s+/g, '_')}.png`;
    const ssPath = path.join(ARTIFACT_DIR, ssFileName);
    await page.screenshot({ path: ssPath, fullPage: false });
    console.log(`Screenshot saved to: ${ssPath}`);
  }

  await browser.close();
  console.log('\nBrowser audit complete.');
}

runBrowserAudit().catch(console.error);

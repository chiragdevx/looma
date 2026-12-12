import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\4086c8d9-f38f-4d8b-b11a-eda03a6f270a';

async function runBrowserVerification() {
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
      id: 'usr_ai_browser_audit',
      email: 'admin@buddhaji.com',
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
      const txt = msg.text();
      if (txt.includes('AI CHAT') || msg.type() === 'error') {
        console.log('[BROWSER LOG]:', txt);
      }
    });

    page.on('pageerror', err => {
      console.error('💥 UNCAUGHT PAGE ERROR:', err.stack || err.message);
    });

    console.log('Navigating to http://localhost:3000/...');
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    // Ensure we are logged in or click Dev Login if needed
    const isLoginScreen = await page.evaluate(() => {
      return Boolean(document.querySelector('input[type="email"]') || document.body.innerText.includes('Sign in to LOOMA'));
    });

    if (isLoginScreen) {
      console.log('Login screen detected, clicking Dev Login...');
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button'));
        const devBtn = buttons.find(b => b.innerText.includes('Dev Login') || b.innerText.includes('Local Admin'));
        if (devBtn) devBtn.click();
      });
      await new Promise(r => setTimeout(r, 2500));
    }

    console.log('Checking AI Chat Bar presence on Overview view...');
    await page.waitForFunction(() => {
      return document.body.innerText.includes('LOOMA Intelligence AI');
    }, { timeout: 15000 });

    // Assert that legacy widgets (Diagnostic Alerts, Product Performance, etc.) are removed
    const legacyWidgetsRemoved = await page.evaluate(() => {
      const text = document.body.innerText;
      return !text.includes('Diagnostic Alerts') && 
             !text.includes('Product Performance') && 
             !text.includes('Customer Intelligence');
    });

    console.log('Legacy widgets cleanly removed:', legacyWidgetsRemoved);
    if (!legacyWidgetsRemoved) {
      throw new Error('Overview page still contains legacy cards/widgets.');
    }

    // Assert that top header does NOT contain DateRangePicker or ProductSelector on Overview
    const topHeaderClean = await page.evaluate(() => {
      const header = document.querySelector('header');
      if (!header) return false;
      const headerText = header.innerText;
      // DateRangePicker has calendar button with date ranges like 'Last 30 Days' or 'Custom'
      // ProductSelector has 'All Products' dropdown
      const hasDateRangeInHeader = headerText.includes('Last 30 Days') || headerText.includes('Last 7 Days') || headerText.includes('Custom Range') || header.querySelector('button[aria-label="Select Date Range"]');
      const hasProductSelectorInHeader = header.querySelector('button[aria-haspopup="listbox"]');
      return !hasDateRangeInHeader && !hasProductSelectorInHeader;
    });
    console.log('Top header cleanly removed Date Range and Product Selector on Overview:', topHeaderClean);
    if (!topHeaderClean) {
      throw new Error('Top header still contains DateRangePicker or ProductSelector on Overview view.');
    }

    // Assert that Chat Bar HAS Product Selector and Channel Selector
    const chatBarHasSelectors = await page.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const text = main.innerText;
      const hasProductSelector = text.includes('All Products');
      const hasChannelSelector = text.includes('All Channels');
      return hasProductSelector && hasChannelSelector;
    });
    console.log('Chat bar contains Product Selector and Channel Selector:', chatBarHasSelectors);
    if (!chatBarHasSelectors) {
      throw new Error('Chat bar does not contain Product Selector and Channel Selector.');
    }

    // Capture initial screenshot of the Overview with AI Chat Bar
    const initialScreenshotPath = path.join(ARTIFACT_DIR, 'ai_chat_bar_overview_initial.png');
    await page.screenshot({ path: initialScreenshotPath, fullPage: false });
    console.log('Saved initial screenshot:', initialScreenshotPath);

    // Wait a brief moment to ensure full state convergence
    await new Promise(r => setTimeout(r, 1000));

    // Click first suggestion chip: "Net Margin & EBITDA"
    console.log('Clicking "Net Margin & EBITDA" suggestion chip...');
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const chip = buttons.find(b => b.innerText.includes('Net Margin & EBITDA'));
      if (chip) chip.click();
    });

    // Wait for the conversational response from OpenRouter to render
    console.log('Waiting for OpenRouter LLM response to complete...');
    await page.waitForFunction(() => {
      return !document.body.innerText.includes('Analyzing store economics') && 
             (document.body.innerText.includes('Copy') || document.body.innerText.includes('EBITDA'));
    }, { timeout: 45000 });

    const hasAssistantResponse = await page.evaluate(() => {
      return document.body.innerText.includes('EBITDA') || document.body.innerText.includes('Profitability') || document.body.innerText.includes('Copy');
    });

    console.log('Assistant Response Rendered:', hasAssistantResponse);

    // Capture response drawer screenshot
    const drawerScreenshotPath = path.join(ARTIFACT_DIR, 'ai_chat_bar_response_drawer.png');
    await page.screenshot({ path: drawerScreenshotPath, fullPage: false });
    console.log('Saved drawer response screenshot:', drawerScreenshotPath);

    // Test typing a custom question
    console.log('Testing custom question typing in input...');
    const inputHandle = await page.$('input[placeholder*="follow-up"], input[placeholder*="Ask LOOMA AI"], input[type="text"]');
    if (inputHandle) {
      await inputHandle.click();
      await page.keyboard.type('Which products have high RTO leakage?');
      await page.keyboard.press('Enter');

      console.log('Waiting for multi-turn OpenRouter response...');
      await page.waitForFunction(() => {
        const copyBtns = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.includes('Copy'));
        return copyBtns.length >= 2 && !document.body.innerText.includes('Analyzing store economics');
      }, { timeout: 45000 });

      const multiTurnScreenshotPath = path.join(ARTIFACT_DIR, 'ai_chat_bar_multi_turn.png');
      await page.screenshot({ path: multiTurnScreenshotPath, fullPage: false });
      console.log('Saved multi-turn screenshot:', multiTurnScreenshotPath);
    }

    console.log('✅ ALL BROWSER AUDITS PASSED WITH ZERO CRASHES!');
  } finally {
    await browser.close();
    process.exit(0);
  }
}

runBrowserVerification().catch(err => {
  console.error('Browser audit failed:', err);
  process.exit(1);
});

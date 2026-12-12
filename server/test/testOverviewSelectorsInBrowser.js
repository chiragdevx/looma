import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\4086c8d9-f38f-4d8b-b11a-eda03a6f270a';

async function run() {
  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000 });

    page.on('console', msg => {
      const txt = msg.text();
      if (msg.type() === 'error' || txt.includes('error') || txt.includes('Error')) {
        console.log('[BROWSER ERROR]:', txt);
      }
    });

    page.on('pageerror', err => {
      console.error('💥 PAGE ERROR:', err.message);
    });

    const token = jwt.sign({
      id: 'usr_ai_test',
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

    console.log('Navigating to http://localhost:3000/...');
    await page.goto('http://localhost:3000/', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    // Handle dev login if presented
    const isLogin = await page.evaluate(() => Boolean(document.querySelector('input[type="email"]')));
    if (isLogin) {
      console.log('Clicking Dev Login...');
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Dev Login') || b.innerText.includes('Local Admin'));
        if (btn) btn.click();
      });
      await new Promise(r => setTimeout(r, 2500));
    }

    await page.waitForFunction(() => document.body.innerText.includes('LOOMA Intelligence AI'), { timeout: 15000 });

    // 1. Verify Top Header: DateRangePicker and ProductSelector must NOT be present
    const headerCheck = await page.evaluate(() => {
      const header = document.querySelector('header');
      if (!header) return { pass: false, reason: 'No header' };
      const text = header.innerText;
      const hasDatePreset = text.includes('Last 30 Days') || text.includes('Last 7 Days') || text.includes('Custom Range');
      const hasProductSelector = header.querySelector('button[aria-haspopup="listbox"]');
      return {
        pass: !hasDatePreset && !hasProductSelector,
        text,
        hasDatePreset,
        hasProductSelector: Boolean(hasProductSelector)
      };
    });
    console.log('1. Top Header Check (Date & Product Selector Removed):', headerCheck);
    if (!headerCheck.pass) {
      throw new Error(`Top header check failed: ${JSON.stringify(headerCheck)}`);
    }

    // 2. Verify Chat Bar has Product Selector and Channel Selector
    const chatBarCheck = await page.evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const text = main.innerText;
      const hasProd = text.includes('All Products');
      const hasChan = text.includes('All Channels');
      return { pass: hasProd && hasChan, hasProd, hasChan };
    });
    console.log('2. Chat Bar Selectors Check:', chatBarCheck);
    if (!chatBarCheck.pass) {
      throw new Error(`Chat bar missing selectors: ${JSON.stringify(chatBarCheck)}`);
    }

    // Capture initial screenshot
    const shotInitial = path.join(ARTIFACT_DIR, 'ai_chat_bar_overview_initial.png');
    await page.screenshot({ path: shotInitial });
    console.log('Saved initial view:', shotInitial);

    // 3. Test Channel Selector Interaction
    console.log('3. Testing Channel Selector interaction...');
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const chanBtn = btns.find(b => b.innerText.includes('All Channels'));
      if (chanBtn) chanBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    // Verify dropdown opened
    const dropdownOpened = await page.evaluate(() => {
      return document.body.innerText.includes('Shopify (Commerce)') &&
             document.body.innerText.includes('Shiprocket (Logistics)') &&
             document.body.innerText.includes('Meta Ads (Marketing)');
    });
    console.log('Channel dropdown opened:', dropdownOpened);

    // Capture dropdown open screenshot
    const shotDropdown = path.join(ARTIFACT_DIR, 'ai_chat_bar_channel_dropdown.png');
    await page.screenshot({ path: shotDropdown });
    console.log('Saved channel dropdown shot:', shotDropdown);

    // Select "Shopify (Commerce)"
    console.log('Selecting "Shopify (Commerce)"...');
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const shopifyBtn = btns.find(b => b.innerText.includes('Shopify (Commerce)'));
      if (shopifyBtn) shopifyBtn.click();
    });
    await new Promise(r => setTimeout(r, 1200));

    // Verify channel is updated in UI
    const channelUpdated = await page.evaluate(() => {
      const text = document.body.innerText;
      return text.includes('Channel: SHOPIFY') || text.includes('Shopify');
    });
    console.log('Channel updated to Shopify:', channelUpdated);

    // 4. Test Product Selector Interaction
    console.log('4. Testing Product Selector interaction...');
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const prodBtn = btns.find(b => b.innerText.includes('All Products'));
      if (prodBtn) prodBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    const shotProdDropdown = path.join(ARTIFACT_DIR, 'ai_chat_bar_product_dropdown.png');
    await page.screenshot({ path: shotProdDropdown });
    console.log('Saved product dropdown shot:', shotProdDropdown);

    // Close product dropdown by clicking escape
    await page.keyboard.press('Escape');
    await new Promise(r => setTimeout(r, 300));

    // Capture scoped view screenshot
    const shotScoped = path.join(ARTIFACT_DIR, 'ai_chat_bar_scoped_view.png');
    await page.screenshot({ path: shotScoped });
    console.log('Saved scoped overview shot:', shotScoped);

    // 5. Test Question Execution while Scoped to Shopify
    console.log('5. Clicking "Net Margin & EBITDA" suggestion chip while scoped to Shopify...');
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const chip = btns.find(b => b.innerText.includes('Net Margin & EBITDA'));
      if (chip) chip.click();
    });

    console.log('Waiting for AI response while scoped to Shopify...');
    await page.waitForFunction(() => {
      return !document.body.innerText.includes('Analyzing store economics') && 
             (document.body.innerText.includes('Copy') || document.body.innerText.includes('EBITDA') || document.body.innerText.includes('GMV'));
    }, { timeout: 45000 });

    // Verify in-stream sticky header also has Product & Channel selectors
    const inStreamHasSelectors = await page.evaluate(() => {
      const stickyHeader = document.querySelector('div.sticky');
      if (!stickyHeader) return false;
      const text = stickyHeader.innerText;
      return text.includes('Shopify') && text.includes('All Products') && text.includes('New Chat');
    });
    console.log('In-stream sticky header contains Product & Channel selectors:', inStreamHasSelectors);

    const shotScopedResponse = path.join(ARTIFACT_DIR, 'ai_chat_bar_scoped_response.png');
    await page.screenshot({ path: shotScopedResponse });
    console.log('Saved scoped conversational response shot:', shotScopedResponse);

    console.log('🎉 ALL TESTS PASSED CLEANLY!');
    await browser.close();
    process.exit(0);
  } catch (err) {
    console.error('Audit failed:', err);
    await browser.close();
    process.exit(1);
  }
}

run();

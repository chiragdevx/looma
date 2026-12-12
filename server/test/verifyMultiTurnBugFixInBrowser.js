import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\4086c8d9-f38f-4d8b-b11a-eda03a6f270a';

async function run() {
  console.log('Launching browser for multi-turn verification...');
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000 });

    const token = jwt.sign({
      id: 'usr_ai_multiturn_fix',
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

    console.log('Step 1: Navigating to Overview...');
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

    console.log('Step 2: Typing "give me last 7 days best performing product"...');
    const inputHandle = await page.$('input[placeholder*="Ask LOOMA AI"], input[placeholder*="Ask a question"], input[type="text"]');
    if (!inputHandle) throw new Error('Chat bar input not found.');

    await inputHandle.click();
    await inputHandle.type('give me last 7 days best performing product');
    await page.keyboard.press('Enter');

    console.log('Waiting for Turn 1 response...');
    await page.waitForFunction(() => {
      const text = document.body.innerText;
      return !text.includes('Analyzing store economics') && 
             (text.includes('S429') || text.includes('S5000') || text.includes('S533') || text.includes('Nebulizer') || text.includes('Copy'));
    }, { timeout: 60000 });

    console.log('Turn 1 rendered! Checking text...');
    const t1Text = await page.evaluate(() => document.body.innerText);
    console.log('--- Turn 1 Raw Text snippet ---:\n', t1Text.slice(0, 500));
    if (t1Text.includes('0 orders and ₹0 revenue') || t1Text.includes('0 orders, ₹0 revenue') || t1Text.includes('zero sales across the board') || t1Text.includes('No Best Performing Product')) {
      throw new Error('FAILED: Turn 1 still reported zero sales or no best performing product!');
    }
    if (!t1Text.includes('S429') && !t1Text.includes('Nebulizer')) {
      throw new Error('FAILED: Turn 1 did not find top product S429 / Nebulizer!');
    }
    console.log('SUCCESS: Turn 1 identified real product S429 (Buddhaji Portable Nebulizer)!');

    console.log('Step 3: Typing follow-up "check from shopify"...');
    const followUp = await page.$('input[placeholder*="follow-up"], input[placeholder*="Ask LOOMA AI"], input[type="text"]');
    if (!followUp) throw new Error('Follow up input not found.');

    await followUp.click();
    await followUp.type('check from shopify');
    await page.keyboard.press('Enter');

    console.log('Waiting for Turn 2 response...');
    await page.waitForFunction(() => {
      const copyBtns = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.includes('Copy'));
      return copyBtns.length >= 2 && !document.body.innerText.includes('Analyzing store economics');
    }, { timeout: 60000 });

    console.log('Turn 2 rendered! Verifying text...');
    const t2Text = await page.evaluate(() => document.body.innerText);
    console.log('--- Turn 2 Raw Text snippet ---:\n', t2Text.slice(0, 500));
    if (t2Text.includes('Total Orders Placed: 0') || t2Text.includes('Gross Placed GMV: ₹0') || t2Text.includes('no sales data available')) {
      throw new Error('FAILED: Turn 2 reported 0 Shopify orders or no sales data!');
    }
    if (!t2Text.includes('S429') && !t2Text.includes('Nebulizer')) {
      throw new Error('FAILED: Turn 2 did not confirm S429 from Shopify!');
    }

    console.log('SUCCESS: Turn 2 confirmed S429 from Shopify with real orders!');

    const screenshotPath = path.join(ARTIFACT_DIR, 'ai_chat_multi_turn_fixed.png');
    await page.screenshot({ path: screenshotPath, fullPage: false });
    console.log('Screenshot saved to:', screenshotPath);
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

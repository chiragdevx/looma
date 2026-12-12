import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function test() {
  const browser = await puppeteer.launch({ executablePath: EDGE_PATH, headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  const token = jwt.sign({ id: 'test_usr', email: 'admin@buddhaji.com', role: 'admin', tenants: ['buddhaji'], activeTenantId: 'buddhaji' }, getSessionSecret(), { expiresIn: '1h' });
  await page.setCookie({ name: COOKIE_NAME, value: token, domain: 'localhost', path: '/' });
  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 2000));

  // Verify dev login if shown
  const isLogin = await page.evaluate(() => Boolean(document.querySelector('input[type="email"]')));
  if (isLogin) {
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Dev Login') || b.innerText.includes('Local Admin'));
      if (btn) btn.click();
    });
    await new Promise(r => setTimeout(r, 2000));
  }

  const headerText = await page.evaluate(() => document.querySelector('header')?.innerText);
  console.log('Header text:', headerText?.replace(/\s+/g, ' '));

  const hasDateRangePicker = await page.evaluate(() => {
    const text = document.querySelector('header')?.innerText || '';
    return text.includes('Last 30 Days') || text.includes('Today') || text.includes('This Month') || text.includes('All Time');
  });
  console.log('DateRangePicker present in header on Overview:', hasDateRangePicker);

  if (!hasDateRangePicker) {
    throw new Error('DateRangePicker is not present in the header on Overview');
  }

  await page.screenshot({ path: 'C:/Users/Samsung/.gemini/antigravity/brain/4086c8d9-f38f-4d8b-b11a-eda03a6f270a/overview_with_date_range_picker.png' });
  console.log('Saved overview_with_date_range_picker.png');
  await browser.close();
}

test().then(() => {
  console.log('✅ DateRangePicker verified successfully in header on Overview!');
  process.exit(0);
}).catch(e => {
  console.error(e);
  process.exit(1);
});

import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import 'dotenv/config';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function testButtons() {
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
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

  await page.goto('http://localhost:3000/#/products', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 2000));

  const buttons = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('button')).map((b, i) => ({
      index: i,
      text: b.innerText.trim(),
      html: b.outerHTML.slice(0, 100)
    }));
  });

  console.log('Found buttons:', JSON.stringify(buttons, null, 2));
  await browser.close();
}

testButtons().catch(console.error);

import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import 'dotenv/config';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function debugPage() {
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900']
  });

  const page = await browser.newPage();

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

  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(r => setTimeout(r, 2000));

  const state = await page.evaluate(() => {
    return {
      url: window.location.href,
      text: document.body.innerText.slice(0, 1000),
      buttons: Array.from(document.querySelectorAll('button, a')).map(b => b.innerText.trim()).filter(Boolean)
    };
  });

  console.log('Page state:', state);
  await browser.close();
}

debugPage().catch(console.error);

import puppeteer from 'puppeteer-core';
import path from 'path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function main() {
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1200']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1200 });

  const loginRes = await fetch('http://localhost:5000/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@buddhaji.com', role: 'admin', tenants: ['buddhaji'], activeTenantId: 'buddhaji' })
  });
  const cookieHeader = loginRes.headers.get('set-cookie');
  const tokenMatch = cookieHeader ? cookieHeader.match(/looma_session=([^;]+)/) : null;

  if (tokenMatch) {
    await page.setCookie({
      name: 'looma_session',
      value: tokenMatch[1],
      domain: 'localhost',
      path: '/'
    });
  }

  page.on('console', msg => console.log('PAGE LOG:', msg.type(), msg.text()));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message));
  page.on('response', res => {
    if (res.url().includes('/api/')) {
      console.log('API RESPONSE:', res.url(), res.status());
    }
  });

  await page.goto('http://localhost:3000/pnl', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 4000));

  const artifactDir = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\8ee92504-7f6d-4362-bb9d-f8e7554b160d';

  // 1. Capture Top View (Hero + 100 Rupee Bar)
  await page.screenshot({ path: path.join(artifactDir, 'pnl_v2_top.png') });
  console.log('Saved pnl_v2_top.png');

  // Scroll to The 5 Simple Steps and click Step 4 (Meta Ads)
  await page.evaluate(() => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = 700;
  });
  await new Promise(r => setTimeout(r, 600));

  // Click Step 4 accordion header
  const step4Btn = await page.evaluate(() => {
    const headers = Array.from(document.querySelectorAll('h4'));
    const step4 = headers.find(h => h.textContent.includes('Step 4'));
    if (step4) {
      step4.closest('[role="button"]').click();
      return true;
    }
    return false;
  });
  await new Promise(r => setTimeout(r, 1000));
  await page.screenshot({ path: path.join(artifactDir, 'pnl_v2_step4_open.png') });
  console.log('Saved pnl_v2_step4_open.png');

  // 3. Scroll to Product Scoreboard and click first product row to open dropdown chart
  await page.evaluate(() => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = 1800;
  });
  await new Promise(r => setTimeout(r, 1000));

  const tableData = await page.evaluate(() => {
    const headers = Array.from(document.querySelectorAll('thead th')).map(th => th.textContent.trim());
    const firstRows = Array.from(document.querySelectorAll('tbody tr')).slice(0, 3).map(tr => {
      return Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim().replace(/\s+/g, ' '));
    });
    const footer = Array.from(document.querySelectorAll('tfoot td')).map(td => td.textContent.trim().replace(/\s+/g, ' '));
    return { headers, firstRows, footer };
  });
  console.log('TABLE DATA INSPECTION:', JSON.stringify(tableData, null, 2));

  await page.screenshot({ path: path.join(artifactDir, 'pnl_v2_table_full.png') });
  console.log('Saved pnl_v2_table_full.png');

  // Click first product row to open dropdown card
  const firstRow = await page.$('table tbody tr');
  if (firstRow) {
    await firstRow.click();
    await new Promise(r => setTimeout(r, 1000));
  }

  await page.screenshot({ path: path.join(artifactDir, 'pnl_v2_dropdown.png') });
  console.log('Saved pnl_v2_dropdown.png');

  await browser.close();
}

main().catch(console.error);

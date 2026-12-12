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

  await page.goto('http://localhost:3000', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 2000));

  // Navigate to PnL
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const pnlBtn = buttons.find(b => b.textContent.includes('P&L Intelligence'));
    if (pnlBtn) pnlBtn.click();
  });
  await new Promise(r => setTimeout(r, 3000));

  const artifactDir = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\927c08ad-200e-43c1-8b80-29731b38a47a';

  // 1. Capture full expanded page with new container padding & clean header
  await page.screenshot({ path: path.join(artifactDir, 'pnl_container_fixed.png') });
  console.log('Saved pnl_container_fixed.png');

  // 2. Click collapse button on sidebar
  const collapsed = await page.evaluate(() => {
    const collapseBtn = document.querySelector('button[aria-label="Collapse Sidebar"]');
    if (collapseBtn) {
      collapseBtn.click();
      return true;
    }
    return false;
  });
  console.log('Sidebar collapse button clicked:', collapsed);
  await new Promise(r => setTimeout(r, 1000));

  // 3. Capture collapsed sidebar view
  await page.screenshot({ path: path.join(artifactDir, 'pnl_sidebar_collapsed_fixed.png') });
  console.log('Saved pnl_sidebar_collapsed_fixed.png');

  await browser.close();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

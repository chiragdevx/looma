import puppeteer from 'puppeteer-core';
import path from 'path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function main() {
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });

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

  await page.goto('http://localhost:3000/team', { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 1500));

  // Click "Invite Team Member" button
  const inviteBtn = await page.waitForSelector('button ::-p-text(Invite Team Member)');
  if (inviteBtn) {
    await inviteBtn.click();
    await new Promise(r => setTimeout(r, 600));

    const artifactDir = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\17a7eb52-ad99-4213-8aab-a5d071886062';
    const screenshotModalPath = path.join(artifactDir, 'invite_modal_open.png');
    await page.screenshot({ path: screenshotModalPath, fullPage: true });
    console.log(`Saved screenshot: ${screenshotModalPath}`);
  }

  await browser.close();
}

main().catch(console.error);

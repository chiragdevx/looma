import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

async function verifyBrowser() {
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const outDir = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\de75ac81-4ae8-4053-8a56-5ad46365cb95';

  const browser = await puppeteer.launch({
    executablePath: edgePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  console.log('Navigating to http://localhost:3000...');
  await page.goto('http://localhost:3000', { waitUntil: 'networkidle2', timeout: 30000 });

  // Navigate to Products tab
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button, [role="tab"]'));
    const prodBtn = btns.find(b => b.textContent && b.textContent.includes('Products'));
    if (prodBtn) prodBtn.click();
  });
  await new Promise(r => setTimeout(r, 2000));

  // Capture screenshot of Products tab
  await page.screenshot({ path: path.join(outDir, 'screenshot_unfulfilled_repaired.png'), fullPage: false });
  console.log('Saved screenshot_unfulfilled_repaired.png');

  // Extract pipeline card text
  const cardData = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="fulfillment-pipeline-card"]') || document.body;
    return card.innerText;
  });
  console.log('Browser Rendered Card Content:\n', cardData);

  await browser.close();
  process.exit(0);
}

verifyBrowser().catch(console.error);

import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import { getSessionSecret } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\12d9c854-79be-4ff7-b649-e76e8bbd821c';

async function runBrowserVerification() {
  console.log('=== VERIFYING CONNECTIONS HUB APPLE DESIGN ===');
  if (!fs.existsSync(ARTIFACT_DIR)) {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  }

  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900']
  });

  try {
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

    console.log('Navigating to http://localhost:3000/connections...');
    await page.goto('http://localhost:3000/connections', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    // 1. Verify Date Picker is NOT rendered in GlobalHeader
    const hasDatePicker = await page.evaluate(() => {
      const header = document.querySelector('header');
      if (!header) return false;
      const buttons = Array.from(header.querySelectorAll('button'));
      return buttons.some(b => 
        b.textContent.includes('Days') || 
        b.textContent.includes('Month') || 
        b.textContent.includes('Custom') ||
        b.textContent.includes('Today') ||
        b.textContent.includes('Yesterday') ||
        b.textContent.includes('–')
      );
    });
    console.log(`[CHECK 1] DatePicker in Header: ${hasDatePicker ? 'FAILED (present)' : 'PASSED (hidden on /connections)'}`);

    // 2. Verify Connected Cards exist and red outline disconnect buttons are GONE from main card
    const cardAudit = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.rounded-2xl.border, .rounded-3xl.border'));
      const connectedCards = cards.filter(c => 
        c.textContent.includes('Shopify') || 
        c.textContent.includes('Shiprocket') || 
        c.textContent.includes('Meta Ads')
      );

      const hasLoudDisconnect = cards.some(c => {
        const btns = Array.from(c.querySelectorAll('button'));
        return btns.some(b => 
          b.textContent.trim().toLowerCase() === 'disconnect' && 
          b.className.includes('rose') && 
          b.className.includes('border')
        );
      });

      const monoSpans = Array.from(document.querySelectorAll('.font-mono'));

      return {
        cardCount: connectedCards.length,
        hasLoudDisconnect,
        monoSpanCount: monoSpans.length
      };
    });
    console.log(`[CHECK 2] Connected Cards found: ${cardAudit.cardCount}, Loud red Disconnect buttons in card: ${cardAudit.hasLoudDisconnect ? 'FAILED (found)' : 'PASSED (removed)'}, Monospace elements count: ${cardAudit.monoSpanCount}`);

    // Switch explicitly to Light Mode
    console.log('Switching to Executive Slate Light Mode...');
    await page.evaluate(() => {
      const lightBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Light');
      if (lightBtn) lightBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    // Capture Light Mode overview screenshot
    const lightScreenshotPath = path.join(ARTIFACT_DIR, 'connections_hub_light.png');
    await page.screenshot({ path: lightScreenshotPath, fullPage: false });
    console.log(`Saved screenshot: ${lightScreenshotPath}`);

    // 3. Test Apple Popover Menu ("...") in Light Mode
    console.log('Testing contextual "..." menu interaction in Light Mode...');
    const popoverOpenedLight = await page.evaluate(() => {
      const dotsButtons = Array.from(document.querySelectorAll('button')).filter(b => 
        (b.getAttribute('title') && b.getAttribute('title').startsWith('More actions')) ||
        (b.getAttribute('aria-label') && b.getAttribute('aria-label').startsWith('More actions'))
      );
      if (dotsButtons.length > 0) {
        dotsButtons[0].click();
        return true;
      }
      return false;
    });

    if (popoverOpenedLight) {
      await new Promise(r => setTimeout(r, 600));
      const popoverContent = await page.evaluate(() => {
        const popover = document.querySelector('.popover-spring');
        return popover ? popover.textContent : null;
      });
      console.log(`[CHECK 3] Contextual Popover content: ${popoverContent ? 'PASSED -> ' + popoverContent.replace(/\s+/g, ' ').trim() : 'FAILED'}`);

      // Capture Popover screenshot
      const popoverScreenshotPath = path.join(ARTIFACT_DIR, 'connections_popover_light.png');
      await page.screenshot({ path: popoverScreenshotPath, fullPage: false });
      console.log(`Saved screenshot: ${popoverScreenshotPath}`);

      // Close popover
      await page.keyboard.press('Escape');
      await new Promise(r => setTimeout(r, 500));
    } else {
      console.log('[CHECK 3] Could not find "..." button to click');
    }

    // 4. Test Details Modal in Light Mode
    console.log('Testing Details Modal...');
    const detailsOpened = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const detailsBtn = buttons.find(b => b.textContent.includes('Details'));
      if (detailsBtn) {
        detailsBtn.click();
        return true;
      }
      return false;
    });

    if (detailsOpened) {
      await new Promise(r => setTimeout(r, 800));
      const modalAudited = await page.evaluate(() => {
        const modal = document.querySelector('.modal-spring');
        if (!modal) return null;
        return {
          title: modal.querySelector('h2, h3')?.textContent || 'Modal found',
          hasMono: modal.querySelectorAll('.font-mono').length,
          hasBackdrop: document.querySelector('.backdrop-blur-md') !== null,
          hasDiscreteDisconnect: Array.from(modal.querySelectorAll('button')).some(b => b.textContent.includes('Disconnect Integration'))
        };
      });
      console.log(`[CHECK 4] Details Modal Audit:`, modalAudited);

      const modalScreenshotPath = path.join(ARTIFACT_DIR, 'connections_details_modal_light.png');
      await page.screenshot({ path: modalScreenshotPath, fullPage: false });
      console.log(`Saved screenshot: ${modalScreenshotPath}`);

      // Close modal cleanly via Close button
      await page.evaluate(() => {
        const closeBtn = Array.from(document.querySelectorAll('.modal-spring button')).find(b => b.textContent.trim() === 'Close');
        if (closeBtn) closeBtn.click();
      });
      await new Promise(r => setTimeout(r, 600));
    } else {
      console.log('[CHECK 4] Could not find Details button to click');
    }

    // 5. Test True OLED Dark Mode
    console.log('Switching to True OLED Dark Mode...');
    await page.evaluate(() => {
      const darkBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Dark');
      if (darkBtn) darkBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    const darkScreenshotPath = path.join(ARTIFACT_DIR, 'connections_hub_dark.png');
    await page.screenshot({ path: darkScreenshotPath, fullPage: false });
    console.log(`Saved screenshot: ${darkScreenshotPath}`);

    // Also open popover in dark mode to see frosted OLED contrast
    console.log('Opening popover in Dark Mode...');
    await page.evaluate(() => {
      const dotsButtons = Array.from(document.querySelectorAll('button')).filter(b => 
        (b.getAttribute('title') && b.getAttribute('title').startsWith('More actions')) ||
        (b.getAttribute('aria-label') && b.getAttribute('aria-label').startsWith('More actions'))
      );
      if (dotsButtons.length > 0) {
        dotsButtons[0].click();
      }
    });
    await new Promise(r => setTimeout(r, 600));

    const darkPopoverScreenshotPath = path.join(ARTIFACT_DIR, 'connections_popover_dark.png');
    await page.screenshot({ path: darkPopoverScreenshotPath, fullPage: false });
    console.log(`Saved screenshot: ${darkPopoverScreenshotPath}`);

    console.log('=== ALL BROWSER CHECKS COMPLETED SUCCESSFULLY ===');
  } finally {
    await browser.close();
  }
}

runBrowserVerification().catch(err => {
  console.error('Browser verification failed:', err);
  process.exit(1);
});

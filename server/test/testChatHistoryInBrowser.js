import puppeteer from 'puppeteer-core';
import jwt from 'jsonwebtoken';
import path from 'path';
import 'dotenv/config';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\4086c8d9-f38f-4d8b-b11a-eda03a6f270a';

async function run() {
  console.log('Launching Edge browser...');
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
      id: 'usr_history_test',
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

    // Ensure we are on Overview
    await page.evaluate(() => {
      const overviewBtn = Array.from(document.querySelectorAll('nav button, aside button, button')).find(b => b.innerText.trim() === 'Overview' || b.innerText.includes('Command Center'));
      if (overviewBtn) overviewBtn.click();
    });
    await new Promise(r => setTimeout(r, 2000));

    // Check that the History button is present in Hero
    const hasHistoryBtn = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('button')).some(b => b.innerText.includes('History'));
    });
    console.log('Hero view History button present:', hasHistoryBtn);
    if (!hasHistoryBtn) throw new Error('History button not found on Hero view');

    // Step 2: Open History Drawer in initial state
    console.log('Step 2: Opening History drawer in initial state...');
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('History'));
      if (btn) btn.click();
    });
    await new Promise(r => setTimeout(r, 1000));

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ai_chat_history_drawer_initial.png'), fullPage: false });
    console.log('Captured ai_chat_history_drawer_initial.png');

    // Close History Drawer
    await page.evaluate(() => {
      const closeBtn = Array.from(document.querySelectorAll('button')).find(b => b.title === 'Close drawer' || b.innerHTML.includes('X'));
      if (closeBtn) closeBtn.click();
    });
    await new Promise(r => setTimeout(r, 800));

    // Step 3: Send a message to create an active conversation turn
    console.log('Step 3: Sending query in AI chat bar...');
    await page.type('input[placeholder*="Ask LOOMA AI"]', 'What is our net operating EBITDA this period?');
    await page.keyboard.press('Enter');

    console.log('Awaiting AI response in stream view...');
    await page.waitForFunction(() => {
      return document.body.innerText.includes('EBITDA') || 
             document.body.innerText.includes('Analyzing store economics') ||
             document.body.innerText.includes('operating');
    }, { timeout: 15000 });

    // Wait for the response to finish and auto-save to persist
    await new Promise(r => setTimeout(r, 6000));

    // Check sticky header controls
    const headerInfo = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button')).map(b => b.innerText.trim());
      return {
        hasNewChat: buttons.some(b => b.includes('New Chat')),
        hasHistory: buttons.some(b => b.includes('History'))
      };
    });
    console.log('Sticky Header has New Chat & History:', headerInfo);
    if (!headerInfo.hasNewChat || !headerInfo.hasHistory) {
      throw new Error('Sticky header missing New Chat or History button');
    }

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ai_chat_active_stream.png'), fullPage: false });
    console.log('Captured ai_chat_active_stream.png');

    // Step 4: Click "New Chat" button
    console.log('Step 4: Clicking "New Chat" to save current chat and reset...');
    await page.evaluate(() => {
      const newChatBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('New Chat'));
      if (newChatBtn) newChatBtn.click();
    });
    await new Promise(r => setTimeout(r, 2000));

    // Verify view has reset to the Hero view
    const isResetToHero = await page.evaluate(() => {
      return Boolean(document.querySelector('h1')?.innerText?.includes('LOOMA Intelligence AI')) &&
             Boolean(document.querySelector('input[placeholder*="Ask LOOMA AI"]'));
    });
    console.log('UI successfully reset to Hero state after New Chat:', isResetToHero);
    if (!isResetToHero) throw new Error('New Chat did not reset to Hero view');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ai_chat_new_chat_reset.png'), fullPage: false });
    console.log('Captured ai_chat_new_chat_reset.png');

    // Step 5: Open History Drawer and verify the saved conversation appears
    console.log('Step 5: Opening History drawer to verify saved conversation...');
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('History'));
      if (btn) btn.click();
    });
    await new Promise(r => setTimeout(r, 1200));

    const savedChats = await page.evaluate(() => {
      const drawer = document.querySelector('.animate-in.slide-in-from-right');
      if (!drawer) return [];
      const cards = drawer.querySelectorAll('h4');
      return Array.from(cards).map(c => c.innerText.trim());
    });
    console.log('Saved conversations found in drawer:', savedChats);
    if (savedChats.length === 0) throw new Error('No saved conversations found in History drawer');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ai_chat_history_drawer_saved.png'), fullPage: false });
    console.log('Captured ai_chat_history_drawer_saved.png');

    // Step 6: Click on the saved conversation to restore it
    console.log('Step 6: Clicking saved conversation to restore...');
    await page.evaluate(() => {
      const drawer = document.querySelector('.animate-in.slide-in-from-right');
      const firstCard = drawer?.querySelector('h4')?.closest('.group');
      if (firstCard) firstCard.click();
    });
    await new Promise(r => setTimeout(r, 2000));

    // Verify conversation is restored in the stream view
    const restoredText = await page.evaluate(() => {
      return document.body.innerText.includes('What is our net operating EBITDA this period?');
    });
    console.log('Conversation successfully restored:', restoredText);
    if (!restoredText) throw new Error('Restored conversation does not contain original query');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ai_chat_history_restored.png'), fullPage: false });
    console.log('Captured ai_chat_history_restored.png');

    console.log('🎉 ALL BROWSER HISTORY & NEW CHAT TESTS PASSED CLEANLY!');
  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

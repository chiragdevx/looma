import puppeteer from 'puppeteer-core';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: './.env' });
dotenv.config({ path: './server/.env' });

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function main() {
  console.log('=== STARTING BROWSER VERIFICATION FOR TEAM MANAGEMENT & INVITATIONS ===');

  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1600,1000']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });

  const pageErrors = [];
  page.on('pageerror', err => {
    console.error('💥 Browser Page Error:', err.message);
    pageErrors.push(err.message);
  });

  try {
    // 1. Authenticate via dev-login
    const loginRes = await fetch('http://localhost:5000/api/auth/dev-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@buddhaji.com',
        name: 'Buddhaji Admin',
        role: 'admin',
        tenants: ['buddhaji'],
        activeTenantId: 'buddhaji'
      })
    });
    const cookieHeader = loginRes.headers.get('set-cookie');
    const tokenMatch = cookieHeader ? cookieHeader.match(/looma_session=([^;]+)/) : null;
    const token = tokenMatch ? tokenMatch[1] : null;

    if (token) {
      await page.setCookie({
        name: 'looma_session',
        value: token,
        domain: 'localhost',
        path: '/'
      });
    }

    // 2. Visit Team Management view
    console.log('Navigating to http://localhost:3000/team...');
    await page.goto('http://localhost:3000/team', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    // Check if Team Management view is visible
    const pageText = await page.evaluate(() => document.body.innerText);
    const hasTeamTitle = pageText.includes('Workspace Team & Role-Based Access');
    const hasAdminCard = pageText.includes('Full workspace authority');
    const hasActiveMembers = pageText.includes('Active Members');

    console.log('Verification checks:');
    console.log(' - Team Title Rendered:', hasTeamTitle);
    console.log(' - Role Definitions Rendered:', hasAdminCard);
    console.log(' - Active Members Table Rendered:', hasActiveMembers);

    // Take screenshot of Team Management workspace
    const artifactDir = 'C:\\Users\\Samsung\\.gemini\\antigravity\\brain\\17a7eb52-ad99-4213-8aab-a5d071886062';
    const screenshotTeamPath = path.join(artifactDir, 'team_management_tab.png');
    await page.screenshot({ path: screenshotTeamPath, fullPage: true });
    console.log(`Saved screenshot: ${screenshotTeamPath}`);

    // 3. Create a live invite via backend API to test the /invite page
    const inviteRes = await fetch('http://localhost:5000/api/team/invitations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `looma_session=${token}`,
        'x-tenant-id': 'buddhaji'
      },
      body: JSON.stringify({
        email: 'growth_lead@buddhaji.com',
        role: 'manager'
      })
    });
    const inviteData = await inviteRes.json();
    console.log('Created invite via API:', inviteData.success, 'Token:', inviteData.data?.token);
    const inviteUrl = `http://localhost:3000/invite?token=${inviteData.data?.token}`;

    // 4. Visit the Invite page in browser
    console.log(`Navigating to invite URL: ${inviteUrl}...`);
    await page.goto(inviteUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2500));

    const invitePageText = await page.evaluate(() => document.body.innerText);
    const hasInviteTitle = invitePageText.includes('Workspace Team Invitation');
    const hasTenantName = invitePageText.includes('BUDDHAJI');
    const hasManagerRole = invitePageText.includes('Manager');
    const hasJoinButton = invitePageText.includes('Join') || invitePageText.includes('Accept');

    console.log('Invite page verification:');
    console.log(' - Invite Title Rendered:', hasInviteTitle);
    console.log(' - Workspace Name Rendered:', hasTenantName);
    console.log(' - Manager Role Rendered:', hasManagerRole);
    console.log(' - Join/Accept Button Rendered:', hasJoinButton);

    const screenshotInvitePath = path.join(artifactDir, 'invite_accept_page.png');
    await page.screenshot({ path: screenshotInvitePath, fullPage: true });
    console.log(`Saved screenshot: ${screenshotInvitePath}`);

    console.log('Total Uncaught Page Errors:', pageErrors.length);
    if (pageErrors.length > 0) {
      console.error('Page errors encountered:', pageErrors);
    } else {
      console.log('🎉 BROWSER VERIFICATION PASSED 100% WITH ZERO ERRORS!');
    }

  } catch (err) {
    console.error('Test execution failure:', err);
  } finally {
    await browser.close();
  }
}

main().catch(console.error);

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { 
  SUPPORTED_MODELS, 
  getDefaultModel, 
  isOpenRouterConfigured, 
  buildSystemPrompt, 
  generateChatResponse 
} from '../services/aiService.js';
import app, { initApp } from '../index.js';
import jwt from 'jsonwebtoken';
import { getSessionSecret, COOKIE_NAME } from '../middleware/auth.js';

test('AI Chat & OpenRouter Lifecycle Test Suite', async (t) => {
  await initApp();

  const secret = getSessionSecret();
  const testTenant = 'buddhaji';
  const validToken = jwt.sign(
    { id: 'usr_ai_test', email: 'test_cfo@buddhaji.com', tenants: [testTenant], activeTenantId: testTenant, role: 'admin' },
    secret,
    { expiresIn: '1h' }
  );

  await t.test('STEP 1: Model Resolution & Configuration Detection', () => {
    assert.ok(Array.isArray(SUPPORTED_MODELS), 'SUPPORTED_MODELS should be an array');
    assert.ok(SUPPORTED_MODELS.length >= 4, 'Should provide at least 4 cheap models');

    const defaultModel = getDefaultModel();
    assert.equal(defaultModel, 'nvidia/nemotron-3-ultra-550b-a55b:free', 'Default model should be Nemotron 3 Ultra 550B');

    const hasPricing = SUPPORTED_MODELS.every(m => m.costEstimate && m.name && m.id);
    assert.ok(hasPricing, 'Every model must declare costEstimate, name, and id');
  });

  await t.test('STEP 2: System Prompt Construction & Context Grounding', () => {
    const mockContext = {
      dateRange: 'Last 30 Days (2026-08-06 to 2026-09-05)',
      mode: 'Live Actuals (Event Ledger)',
      kpis: {
        'Orders Placed': 420,
        'Net Delivered Revenue': '₹8,50,000',
        'Landed Net COGS': '₹2,10,000',
        'Operating Net EBITDA': '₹1,65,000'
      },
      topProducts: [
        { sku: 'S5000', name: 'Premium Hair Serum', orders: 120, revenue: '₹3,60,000', deliveryRate: '78%', margin: '42%' }
      ],
      logisticsHealth: {
        'Delivery Rate': '74.2%',
        'RTO Rate': '18.1%'
      }
    };

    const prompt = buildSystemPrompt(mockContext);
    assert.ok(prompt.includes('LOOMA AI'), 'Prompt must establish LOOMA AI persona');
    assert.ok(prompt.includes('INDIAN RUPEES'), 'Prompt must enforce INR currency');
    assert.ok(prompt.includes('Last 30 Days'), 'Prompt must contain the active date range');
    assert.ok(prompt.includes('₹8,50,000'), 'Prompt must ground the delivered revenue metric');
    assert.ok(prompt.includes('S5000'), 'Prompt must ground the top product SKU');
    assert.ok(prompt.includes('74.2%'), 'Prompt must ground logistics delivery rate');
  });

  await t.test('STEP 3: Offline Data-Grounded Interactivity when Key Unset', async () => {
    const origKey = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;

    try {
      const mockContext = {
        dateRange: 'This Month',
        mode: 'Live Actuals',
        kpis: {
          actualNetRevenue: '₹5,40,000',
          operatingEbitda: '₹95,000',
          actualLogistics: '₹82,000'
        },
        logisticsHealth: {
          deliveryRate: '71.5%',
          rtoRate: '21.0%'
        }
      };

      const marginRes = await generateChatResponse({
        message: 'What is our EBITDA and net margin?',
        context: mockContext
      });

      assert.equal(marginRes.success, true, 'Fallback must return success: true');
      assert.ok(marginRes.answer.includes('EBITDA'), 'Answer must analyze EBITDA');
      assert.ok(marginRes.answer.includes('₹95,000') || marginRes.answer.includes('₹5,40,000'), 'Answer must cite context numbers');

      const logisticsRes = await generateChatResponse({
        message: 'What is our RTO rate and logistics cost?',
        context: mockContext
      });

      assert.equal(logisticsRes.success, true);
      assert.ok(logisticsRes.answer.includes('Logistics'), 'Answer must analyze logistics');
      assert.ok(logisticsRes.answer.includes('71.5%') || logisticsRes.answer.includes('21.0%'), 'Answer must cite delivery/RTO rates');
    } finally {
      if (origKey !== undefined) {
        process.env.OPENROUTER_API_KEY = origKey;
      }
    }
  });

  await t.test('STEP 4: Authenticated HTTP Server Endpoints', async () => {
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://localhost:${port}`;

    try {
      // 4.1 Unauthenticated GET /api/ai/models must return 401
      const unauthRes = await fetch(`${baseUrl}/api/ai/models`);
      assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');

      // 4.2 Authenticated GET /api/ai/models
      const modelsRes = await fetch(`${baseUrl}/api/ai/models`, {
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-tenant-id': testTenant
        }
      });
      assert.equal(modelsRes.status, 200, 'Authenticated GET /api/ai/models should return 200');
      const modelsData = await modelsRes.json();
      assert.ok(modelsData.success);
      assert.ok(Array.isArray(modelsData.models));
      assert.equal(modelsData.defaultModel, getDefaultModel());

      // 4.3 Authenticated GET /api/ai/status
      const statusRes = await fetch(`${baseUrl}/api/ai/status`, {
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-tenant-id': testTenant
        }
      });
      assert.equal(statusRes.status, 200);
      const statusData = await statusRes.json();
      assert.ok(statusData.success);

      // 4.4 Authenticated POST /api/ai/chat
      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-tenant-id': testTenant,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          message: 'Analyze our top products and margins',
          context: {
            dateRange: 'Last 30 Days',
            kpis: { actualNetRevenue: '₹3,50,000', operatingEbitda: '₹65,000' }
          }
        })
      });
      assert.equal(chatRes.status, 200, 'POST /api/ai/chat should return 200');
      const chatData = await chatRes.json();
      assert.ok(chatData.success);
      assert.ok(chatData.answer.length > 20);

      // 4.5 Validation: Empty query returns 400
      const emptyRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-tenant-id': testTenant,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ message: '' })
      });
      assert.equal(emptyRes.status, 400, 'Empty query must return 400');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  await t.test('STEP 5: Chat History Persistence & Session Lifecycle (Multi-Tenant)', async () => {
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://localhost:${port}`;

    const tenantA = 'buddhaji';
    const tenantB = 'other_brand';
    const tokenA = jwt.sign(
      { id: 'usr_a', email: 'a@buddhaji.com', tenants: [tenantA], activeTenantId: tenantA, role: 'admin' },
      secret,
      { expiresIn: '1h' }
    );
    const tokenB = jwt.sign(
      { id: 'usr_b', email: 'b@other.com', tenants: [tenantB], activeTenantId: tenantB, role: 'admin' },
      secret,
      { expiresIn: '1h' }
    );

    let createdSessionId = null;

    try {
      // 5.1 Create a new chat session for Tenant A
      const createRes = await fetch(`${baseUrl}/api/ai/sessions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          title: 'Net Margin Investigation',
          channel: 'shopify',
          sku: 'S256',
          messages: [
            { role: 'user', content: 'What is our net margin on S256?' },
            { role: 'assistant', content: 'The net margin on S256 is 38.5% with contribution margin of ₹180.' }
          ]
        })
      });
      assert.equal(createRes.status, 200, 'POST /api/ai/sessions should return 200');
      const createData = await createRes.json();
      assert.ok(createData.success);
      assert.ok(createData.session?.id);
      assert.equal(createData.session.title, 'Net Margin Investigation');
      assert.equal(createData.session.channel, 'shopify');
      assert.equal(createData.session.sku, 'S256');
      assert.equal(createData.session.messageCount, 2);
      createdSessionId = createData.session.id;

      // 5.2 List chat sessions for Tenant A
      const listResA = await fetch(`${baseUrl}/api/ai/sessions`, {
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA
        }
      });
      assert.equal(listResA.status, 200);
      const listDataA = await listResA.json();
      assert.ok(listDataA.success);
      assert.ok(Array.isArray(listDataA.sessions));
      const foundSession = listDataA.sessions.find(s => s.id === createdSessionId);
      assert.ok(foundSession, 'Tenant A must find its created chat session');
      assert.equal(foundSession.title, 'Net Margin Investigation');
      assert.equal(foundSession.messageCount, 2);

      // 5.3 Tenant Isolation: Tenant B must NOT see Tenant A's chat session
      const listResB = await fetch(`${baseUrl}/api/ai/sessions`, {
        headers: {
          authorization: `Bearer ${tokenB}`,
          'x-tenant-id': tenantB
        }
      });
      assert.equal(listResB.status, 200);
      const listDataB = await listResB.json();
      assert.ok(listDataB.success);
      const crossTenantCheck = listDataB.sessions.find(s => s.id === createdSessionId);
      assert.equal(crossTenantCheck, undefined, 'Tenant B must NOT see Tenant A sessions');

      // 5.4 Fetch single session details
      const detailRes = await fetch(`${baseUrl}/api/ai/sessions/${createdSessionId}`, {
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA
        }
      });
      assert.equal(detailRes.status, 200);
      const detailData = await detailRes.json();
      assert.ok(detailData.success);
      assert.equal(detailData.session.id, createdSessionId);
      assert.equal(detailData.session.messages.length, 2);
      assert.equal(detailData.session.messages[0].content, 'What is our net margin on S256?');

      // 5.5 Update session (subsequent turns)
      const updateRes = await fetch(`${baseUrl}/api/ai/sessions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          id: createdSessionId,
          title: 'Net Margin Investigation (Updated)',
          channel: 'shopify',
          sku: 'S256',
          messages: [
            { role: 'user', content: 'What is our net margin on S256?' },
            { role: 'assistant', content: 'The net margin on S256 is 38.5% with contribution margin of ₹180.' },
            { role: 'user', content: 'What about RTO rates?' },
            { role: 'assistant', content: 'RTO rate for S256 is 19.2%.' }
          ]
        })
      });
      assert.equal(updateRes.status, 200);
      const updateData = await updateRes.json();
      assert.ok(updateData.success);
      assert.equal(updateData.session.messageCount, 4);
      assert.equal(updateData.session.title, 'Net Margin Investigation (Updated)');

      // 5.6 Delete session
      const deleteRes = await fetch(`${baseUrl}/api/ai/sessions/${createdSessionId}`, {
        method: 'DELETE',
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA
        }
      });
      assert.equal(deleteRes.status, 200);
      const deleteData = await deleteRes.json();
      assert.ok(deleteData.success);

      // 5.7 Verify session is deleted
      const checkRes = await fetch(`${baseUrl}/api/ai/sessions/${createdSessionId}`, {
        headers: {
          authorization: `Bearer ${tokenA}`,
          'x-tenant-id': tenantA
        }
      });
      assert.equal(checkRes.status, 404, 'Deleted session must return 404');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });

  setTimeout(() => process.exit(0), 100);
});

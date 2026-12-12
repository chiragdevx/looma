import express from 'express';
import { 
  generateChatResponse, 
  SUPPORTED_MODELS, 
  getDefaultModel, 
  isOpenRouterConfigured 
} from '../services/aiService.js';
import { resolveQueryContext } from '../services/aiTimeframeResolver.js';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

const router = express.Router();

function getTenantId(req) {
  const tenantId = req.tenantId || req.user?.activeTenantId || req.user?.tenantId;
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    throw new Error('Tenant workspace context could not be resolved from authenticated memberships.');
  }
  return String(tenantId).trim();
}

/**
 * GET /api/ai/status
 * Returns current configuration status and default model
 */
router.get('/status', (req, res) => {
  try {
    res.json({
      success: true,
      isConfigured: isOpenRouterConfigured(),
      defaultModel: getDefaultModel(),
      supportedModels: SUPPORTED_MODELS
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/ai/models
 * Returns the list of curated low-cost OpenRouter models
 */
router.get('/models', (req, res) => {
  try {
    res.json({
      success: true,
      models: SUPPORTED_MODELS,
      defaultModel: getDefaultModel(),
      isConfigured: isOpenRouterConfigured()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/ai/chat
 * Generates an executive AI answer grounded in live store data
 */
router.post('/chat', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { message, history = [], context = {}, model = null } = req.body || {};

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Query message is required.'
      });
    }

    // Embed tenant identity safely into context
    const baseContext = {
      ...context,
      tenantId
    };

    // Dynamically resolve timeframe & channel from the natural language query and conversation history!
    const { context: enrichedContext, resolvedTimeframe, isDynamicallyResolved } = await resolveQueryContext({
      tenantId,
      message,
      history,
      activeContext: baseContext,
      channel: baseContext.selectedChannel || 'all',
      productId: baseContext.selectedProduct || 'ALL'
    });


    const response = await generateChatResponse({
      message,
      history,
      context: enrichedContext,
      model
    });

    res.json({
      ...response,
      resolvedTimeframe: resolvedTimeframe?.label || null,
      isDynamicallyResolved
    });
  } catch (err) {
    console.error('AI Chat Error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'Failed to process AI chat request.'
    });
  }
});


/**
 * GET /api/ai/sessions
 * Returns all saved chat sessions for the active tenant
 */
router.get('/sessions', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const rows = await queryAllAsync(
      `SELECT id, tenant_id, user_id, title, messages_json, channel, sku, created_at, updated_at 
       FROM ai_chat_sessions 
       WHERE tenant_id = ? 
       ORDER BY updated_at DESC`,
      [tenantId]
    );

    const sessions = rows.map(r => {
      let parsed = [];
      try {
        parsed = JSON.parse(r.messages_json || '[]');
      } catch (e) {}

      const lastMsg = parsed[parsed.length - 1];
      return {
        id: r.id,
        title: r.title || 'Untitled Conversation',
        channel: r.channel || 'all',
        sku: r.sku || 'ALL',
        messageCount: parsed.length,
        lastMessage: lastMsg?.content ? (lastMsg.content.slice(0, 100) + (lastMsg.content.length > 100 ? '...' : '')) : '',
        created_at: r.created_at,
        updated_at: r.updated_at
      };
    });

    res.json({ success: true, sessions });
  } catch (err) {
    console.error('Fetch AI Sessions Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/ai/sessions/:id
 * Returns a specific saved session with full message history
 */
router.get('/sessions/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;

    const row = await queryOneAsync(
      `SELECT * FROM ai_chat_sessions WHERE id = ? AND tenant_id = ?`,
      [id, tenantId]
    );

    if (!row) {
      return res.status(404).json({ success: false, error: 'Chat session not found.' });
    }

    let messages = [];
    try {
      messages = JSON.parse(row.messages_json || '[]');
    } catch (e) {}

    res.json({
      success: true,
      session: {
        id: row.id,
        title: row.title,
        channel: row.channel || 'all',
        sku: row.sku || 'ALL',
        messages,
        created_at: row.created_at,
        updated_at: row.updated_at
      }
    });
  } catch (err) {
    console.error('Get AI Session Detail Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/ai/sessions
 * Saves or updates an AI chat session in the tenant account
 */
router.post('/sessions', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const userId = req.user?.id || null;
    const { id, title, messages = [], channel = 'all', sku = 'ALL' } = req.body || {};

    if (!Array.isArray(messages)) {
      return res.status(400).json({ success: false, error: 'Messages must be an array.' });
    }

    const messagesJson = JSON.stringify(messages);
    const now = new Date().toISOString();

    // Derive auto-title if missing or blank
    let finalTitle = (title || '').trim();
    if (!finalTitle) {
      const firstUserTurn = messages.find(m => m.role === 'user');
      if (firstUserTurn?.content) {
        finalTitle = firstUserTurn.content.trim().slice(0, 50);
        if (firstUserTurn.content.trim().length > 50) finalTitle += '...';
      } else {
        finalTitle = 'Financial Analysis Session';
      }
    }

    let sessionId = id;
    if (sessionId) {
      const existing = await queryOneAsync(
        `SELECT id FROM ai_chat_sessions WHERE id = ? AND tenant_id = ?`,
        [sessionId, tenantId]
      );
      if (existing) {
        await executeAsync(
          `UPDATE ai_chat_sessions 
           SET title = ?, messages_json = ?, channel = ?, sku = ?, updated_at = ? 
           WHERE id = ? AND tenant_id = ?`,
          [finalTitle, messagesJson, channel, sku, now, sessionId, tenantId]
        );

        return res.json({
          success: true,
          session: {
            id: sessionId,
            title: finalTitle,
            channel,
            sku,
            messageCount: messages.length,
            updated_at: now
          }
        });
      }
    }

    sessionId = sessionId || `chat_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    await executeAsync(
      `INSERT INTO ai_chat_sessions 
       (id, tenant_id, user_id, title, messages_json, channel, sku, created_at, updated_at) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sessionId, tenantId, userId, finalTitle, messagesJson, channel, sku, now, now]
    );

    res.json({
      success: true,
      session: {
        id: sessionId,
        title: finalTitle,
        channel,
        sku,
        messageCount: messages.length,
        created_at: now,
        updated_at: now
      }
    });
  } catch (err) {
    console.error('Save AI Session Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/ai/sessions/:id
 * Deletes a chat session from the tenant account
 */
router.delete('/sessions/:id', async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id } = req.params;

    await executeAsync(
      `DELETE FROM ai_chat_sessions WHERE id = ? AND tenant_id = ?`,
      [id, tenantId]
    );

    res.json({ success: true, deletedId: id });
  } catch (err) {
    console.error('Delete AI Session Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

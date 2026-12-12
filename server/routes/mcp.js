import express from 'express';
import {
  callShiprocketTool,
  listMcpTools,
  initializeMcp,
  syncShiprocketViaMcp
} from '../services/mcpClient.js';
import { testDirectShiprocketConnection } from '../services/shiprocketDirectService.js';
import { queryAllAsync, queryOneAsync, executeAsync } from '../db/database.js';

const router = express.Router();

// Trigger Manual or Date-Range Sync
router.post('/sync', async (req, res) => {
  try {
    const { dateFrom, dateTo, channelName, endpoint } = req.body;
    
    // Get stored endpoint if not provided
    const endpointSetting = await queryOneAsync("SELECT value FROM settings WHERE key = 'mcp_endpoint'");
    const activeEndpoint = endpoint || endpointSetting?.value;

    const result = await syncShiprocketViaMcp({
      dateFrom,
      dateTo,
      channelName: channelName || 'CUSTOM',
      endpoint: activeEndpoint
    });

    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Test Connection & Handshake with Direct Shiprocket REST API or MCP Fallback
router.post('/test-connection', async (req, res) => {
  try {
    if (process.env.SHIPROCKET_API_EMAIL && process.env.SHIPROCKET_API_PASSWORD) {
      const directConn = await testDirectShiprocketConnection();
      if (directConn.connected) {
        return res.json({
          success: true,
          connected: true,
          status: 'CONNECTED',
          engine: 'DIRECT_REST_API',
          company: directConn.company || 'Buddhaji Shiprocket Account'
        });
      }
    }

    const { endpoint } = req.body || {};
    const endpointSetting = await queryOneAsync("SELECT value FROM settings WHERE key = 'mcp_endpoint'");
    const activeEndpoint = endpoint || endpointSetting?.value;

    const initResult = await initializeMcp(activeEndpoint);
    const toolsResult = await listMcpTools(activeEndpoint);

    res.json({
      success: initResult.status === 200,
      connected: initResult.status === 200,
      engine: 'MCP_VIASOCKET',
      init: initResult.data,
      tools: toolsResult.data?.result?.tools || []
    });
  } catch (err) {
    console.error('Shiprocket connection test error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// List Tools available on MCP Server
router.get('/tools', async (req, res) => {
  try {
    const endpointSetting = await queryOneAsync("SELECT value FROM settings WHERE key = 'mcp_endpoint'");
    const toolsResult = await listMcpTools(endpointSetting?.value);
    res.json({ success: true, data: toolsResult.data?.result?.tools || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Call raw tool action for debugging or advanced queries
router.post('/call-action', async (req, res) => {
  try {
    const { actionName, instructions, threadId } = req.body;
    const endpointSetting = await queryOneAsync("SELECT value FROM settings WHERE key = 'mcp_endpoint'");
    const result = await callShiprocketTool({
      actionName,
      instructions,
      threadId,
      endpoint: endpointSetting?.value
    });
    res.json({ success: true, data: result.data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Sync Logs History
router.get('/logs', async (req, res) => {
  try {
    const logs = await queryAllAsync('SELECT * FROM mcp_sync_logs ORDER BY timestamp DESC LIMIT 50');
    const parsed = logs.map(l => {
      try {
        return { ...l, details: JSON.parse(l.details) };
      } catch (e) {
        return l;
      }
    });
    res.json({ success: true, data: parsed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;

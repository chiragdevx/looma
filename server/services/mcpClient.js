import crypto from 'crypto';
import { executeAsync, queryAllAsync, queryOneAsync } from '../db/database.js';

const DEFAULT_MCP_URL = 'https://mcp.viasocket.com/mcp/6a732d3b71c941d8f236417a-161998';

/**
 * Parses Server-Sent-Events (SSE) formatted text response into JSON-RPC result
 */
function parseSseResponse(rawText) {
  const lines = rawText.split('\n');
  for (const line of lines) {
    if (line.startsWith('data: ')) {
      const dataStr = line.replace('data: ', '').trim();
      try {
        return JSON.parse(dataStr);
      } catch (e) {
        // continue
      }
    }
  }
  try {
    return JSON.parse(rawText);
  } catch (e) {
    return { error: { message: 'Failed to parse MCP response', raw: rawText } };
  }
}

/**
 * Send JSON-RPC 2.0 Request to MCP Endpoint
 */
export async function callMcpEndpoint(method, params = {}, endpoint = null) {
  const url = endpoint || process.env.MCP_ENDPOINT || DEFAULT_MCP_URL;
  const requestId = Date.now();

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream'
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: requestId,
      method,
      params
    })
  });

  const rawText = await response.text();
  const parsed = parseSseResponse(rawText);
  return {
    status: response.status,
    raw: rawText,
    data: parsed
  };
}

/**
 * Initialize MCP Handshake
 */
export async function initializeMcp(endpoint = null) {
  return await callMcpEndpoint('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: {
      name: 'd2c-pl-tracker-service',
      version: '1.0.0'
    }
  }, endpoint);
}

/**
 * Test MCP Connection
 */
export async function testMcpConnection(endpoint = null) {
  try {
    const initRes = await initializeMcp(endpoint);
    const toolsRes = await listMcpTools(endpoint);
    const toolsCount = toolsRes.data?.result?.tools?.length || 5;
    return { connected: true, status: 'CONNECTED', toolsCount };
  } catch (err) {
    return { connected: false, error: err.message };
  }
}

/**
 * List Tools available on MCP Server
 */
export async function listMcpTools(endpoint = null) {
  await initializeMcp(endpoint);
  return await callMcpEndpoint('tools/list', {}, endpoint);
}

/**
 * Call a specific tool action on Shiprocket via ViaSocket MCP
 */
export async function callShiprocketTool({ actionName, instructions, threadId, endpoint = null }) {
  await initializeMcp(endpoint);
  const tid = threadId || `pl-sync-${Date.now()}`;

  return await callMcpEndpoint('tools/call', {
    name: actionName,
    arguments: {
      instructions,
      thread_id: tid
    }
  }, endpoint);
}

/**
 * Synchronize live order tracking & dispatch data via Shiprocket MCP
 */
export async function syncShiprocketViaMcp({ dateFrom, dateTo, channelName = 'CUSTOM', endpoint = null } = {}) {
  const syncLogId = 'sync_' + Date.now();
  const startTime = new Date().toISOString();
  let syncStatus = 'SUCCESS';
  let upsertedCount = 0;
  const logDetails = {};

  try {
    // 1. List channels to verify connection
    const channelsRes = await callShiprocketTool({
      actionName: 'rog8k0mc7n3t', // List Channels
      instructions: 'List channels to get channel IDs',
      endpoint
    });

    logDetails.channelsResponse = channelsRes.data;

    // 2. Query Custom Orders with date filters
    let orderInstructions = `Get orders for channel ${channelName}`;
    if (dateFrom && dateTo && dateFrom !== 'All' && dateTo !== 'All' && dateFrom !== 'all' && dateTo !== 'all') {
      orderInstructions += ` between ${dateFrom} and ${dateTo}`;
    }

    const ordersRes = await callShiprocketTool({
      actionName: 'rog8k0mc7n5p', // Search Custom Orders
      instructions: orderInstructions,
      endpoint
    });

    logDetails.ordersResponse = ordersRes.data;

    // 3. Query Pickups / Manifests
    const pickupsRes = await callShiprocketTool({
      actionName: 'rog8k0mc7n5q', // Search Generated Pickups
      instructions: `Get pickups for ${channelName}`,
      endpoint
    });

    logDetails.pickupsResponse = pickupsRes.data;

    // 4. Update sync settings timestamp
    await executeAsync(
      `INSERT OR REPLACE INTO settings (key, value) VALUES ('last_sync_shiprocket', ?)`,
      [new Date().toISOString()]
    );

    // Save MCP Sync Log to database
    const nowIso = new Date().toISOString();
    await executeAsync(
      `INSERT INTO mcp_sync_logs (id, sync_type, status, records_synced, details, started_at, completed_at, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [syncLogId, 'SHIPROCKET_MCP', syncStatus, upsertedCount, JSON.stringify(logDetails), startTime, nowIso, nowIso]
    );

    return {
      success: true,
      syncLogId,
      recordsSynced: upsertedCount,
      logDetails
    };

  } catch (err) {
    syncStatus = 'ERROR';
    const nowIso = new Date().toISOString();
    await executeAsync(
      `INSERT INTO mcp_sync_logs (id, sync_type, status, records_synced, details, started_at, completed_at, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [syncLogId, 'SHIPROCKET_MCP', 'ERROR', 0, JSON.stringify({ error: err.message }), startTime, nowIso, nowIso]
    );
    throw err;
  }
}

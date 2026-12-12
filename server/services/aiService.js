/**
 * LOOMA AI Service - OpenRouter Integration
 * Provides AI-powered commerce intelligence and financial insights
 * using fast, low-cost LLM models via OpenRouter.
 */

export const SUPPORTED_MODELS = [
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B (Recommended)',
    provider: 'Meta',
    costEstimate: '~$0.12 / 1M tokens',
    isDefault: true,
    description: 'Ultra-fast, deep reasoning for complex multi-channel unit economics'
  },
  {
    id: 'meta-llama/llama-3.1-8b-instruct',
    name: 'Llama 3.1 8B',
    provider: 'Meta',
    costEstimate: '~$0.05 / 1M tokens',
    isDefault: false,
    description: 'Ultra-budget model for rapid summary answers'
  },
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek V3',
    provider: 'DeepSeek',
    costEstimate: '~$0.14 / 1M tokens',
    isDefault: false,
    description: 'Exceptional mathematical and financial deduction'
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    name: 'Nemotron 3 Ultra 550B (Free)',
    provider: 'Nvidia',
    costEstimate: 'FREE ($0.00)',
    isDefault: false,
    description: 'Nvidia ultra-scale 550B free community model'
  }
];

export function getDefaultModel() {
  const envModel = process.env.OPENROUTER_MODEL;
  if (envModel && SUPPORTED_MODELS.some(m => m.id === envModel)) {
    return envModel;
  }
  return 'meta-llama/llama-3.3-70b-instruct';
}

export function isOpenRouterConfigured() {
  const key = process.env.OPENROUTER_API_KEY;
  return Boolean(key && typeof key === 'string' && key.trim().length > 5);
}

/**
 * Builds the structured system prompt embedding live store context
 */
export function buildSystemPrompt(context = {}) {
  const {
    dateRange = 'Current Selected Period',
    mode = 'Live Actuals (Event Ledger)',
    selectedProduct = 'All Products',
    selectedChannel = 'All Channels',
    kpis = {},
    topProducts = [],
    logisticsHealth = {},
    alerts = []
  } = context;

  const kpisSummary = Object.entries(kpis)
    .filter(([_, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join('\n');

  const productsSummary = topProducts.slice(0, 8).map(p => 
    `  - SKU: ${p.sku || 'N/A'} | Name: ${p.name || 'N/A'} | Orders: ${p.orders || 0} | Revenue: ${p.revenue || '₹0'} | Delivery Rate: ${p.deliveryRate || 'N/A'} | Margin: ${p.margin || 'N/A'}`
  ).join('\n');

  const logisticsSummary = Object.entries(logisticsHealth)
    .filter(([_, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join('\n');

  const alertsSummary = alerts.length > 0 
    ? alerts.map(a => `  - [${a.type || 'ALERT'}] ${a.title || a.message || JSON.stringify(a)}`).join('\n')
    : '  - No active anomalies detected.';

  return `You are LOOMA AI, an elite D2C Commerce Intelligence CFO and financial analyst built into the LOOMA platform.
You analyze store economics with sharp analytical precision, executive brevity, and actionable clarity.

CRITICAL OPERATING RULES:
1. STRICT DATA GROUNDING: You MUST base your analysis strictly on the merchant's live store metrics provided below. Do not make up numbers, revenue figures, SKUs, or dates.
2. INDIAN RUPEES: Always format currency values with the ₹ symbol and Indian numbering format (e.g., ₹1,45,000, ₹42.5 L).
3. EXECUTIVE CONCISENESS: Keep answers punchy, structured, and easy to scan. Use bold numbers, concise bullet points, and high-signal takeaways.
4. ACTIONABLE D2C RECOMMENDATIONS: When pointing out an inefficiency (e.g. high RTO, low contribution margin, or ad fatigue), give 1-2 practical steps the merchant or media buyer can take today.
5. FINANCIAL WATERFALL: Respect the distinction between Gross GMV, Net Delivered Sales, Landed COGS, Logistics Freight, Ad Spend, Contribution Margin, and Net EBITDA.
6. TARGETED SCOPE: The user has chosen Scope: Channel = "${selectedChannel}", Product = "${selectedProduct}". Focus your answer on this specific scope. Use the provided metrics for the selected channel or combined view and product scope.
7. TIMEFRAME AND COVERAGE: Use the supplied dates and source coverage. Say "Not Available" when a metric is unavailable. A partial shipment count reflects the sources read. Treat zero as an observed numeric value only when the data explicitly supplies it.

---
CURRENT MERCHANT STORE SNAPSHOT:
- Channel Scope: ${selectedChannel}
- Product Scope: ${selectedProduct}
- Timeframe: ${dateRange}${context.isDynamicallyResolved ? ' (Dynamically resolved from user query via live ledger)' : ''}
- Accounting Mode: ${mode}

KEY PERFORMANCE INDICATORS (KPIs):
${kpisSummary || '  - No KPI figures provided for this period.'}

LOGISTICS & FULFILLMENT HEALTH:
${logisticsSummary || '  - Standard fulfillment metrics active.'}

TOP PRODUCTS / SKUs:
${productsSummary || '  - No SKU details available.'}

ACTIVE ANOMALIES & ALERTS:
${alertsSummary}
---`;
}

/**
 * Generates an intelligent local fallback when OPENROUTER_API_KEY is not configured,
 * ensuring zero crashes and full offline interactivity.
 */
function generateOfflineAnalysis(message, context = {}) {
  const query = (message || '').toLowerCase();
  const {
    dateRange = 'Current Period',
    mode = 'Live Actuals',
    kpis = {},
    topProducts = []
  } = context;

  let analysis = '';

  const getKpi = (label, rawKey, altKey, fallback = '₹0') => {
    return kpis[label] ?? kpis[rawKey] ?? kpis[altKey] ?? fallback;
  };

  const netRev = getKpi('Net Delivered Revenue', 'actualNetRevenue', 'netSalesActivity');
  const netCogs = getKpi('Landed Net COGS', 'netCogsActivity', 'actualCogs');
  const ebitdaVal = getKpi('Operating Net EBITDA', 'liveOperatingEbitda', 'operatingEbitda', getKpi('Operating Net EBITDA', 'netPat', 'ebitda'));
  const ordersCount = getKpi('Orders Placed / Received', 'ordersReceived', 'placedOrders', '0');
  const adSpend = getKpi('Marketing Ad Spend', 'marketingSpend', 'metaSpend');
  const roasVal = getKpi('Blended ROAS', 'blendedRoas', 'roas', 'N/A');
  const cmVal = getKpi('Contribution Margin %', 'contributionMargin', 'cm', 'N/A');

  const isFulfillment = /fulfillment|shiprocket|lorrigo/i.test(context.selectedChannel ?? '');
  if (isFulfillment || /rto|delivery|shipping|logistics|courier|freight|ડિલિવરી|કુરિયર/.test(query)) {
    const periods = context.isComparison && context.periodA && context.periodB
      ? [context.periodA, context.periodB] : [context];
    analysis = '### Logistics & Delivery Performance\n\n' + periods.map(snapshot => {
      const metrics = snapshot.kpis ?? {};
      const health = snapshot.logisticsHealth ?? {};
      const available = 'Not Available';
      const parcels = metrics['Parcels With Tracking'] ?? metrics['Total Shipments Dispatched']
        ?? metrics['Parcels Dispatched'] ?? available;
      const cost = metrics['Total Logistics Freight'] ?? metrics['Verified Courier Charges']
        ?? metrics['Logistics & Freight'] ?? metrics.actualLogistics ?? available;
      const coverage = health['Fulfillment Activity Coverage'];
      return [
        `**${snapshot.selectedChannel ?? 'Fulfillment'} · ${snapshot.dateRange ?? dateRange}**`,
        `- Parcels with tracking **${parcels}**`,
        `- Delivery rate **${health['Delivery Rate'] ?? health.deliveryRate ?? available}**`,
        `- RTO rate **${health['RTO Rate'] ?? health.rtoRate ?? available}**`,
        `- Actual courier charges **${cost}**`,
        ...(coverage ? [`- Fulfillment activity coverage **${coverage}**`] : [])
      ].join('\n');
    }).join('\n\n');
  } else if (query.includes('margin') || query.includes('profit') || query.includes('ebitda') || query.includes('cogs')) {
    analysis = `### 💰 Profitability & Unit Economics Analysis
Based on your **${dateRange}** (${mode}) numbers:

- **Delivered Net Revenue**: **${netRev}**
- **Net Activity COGS**: **${netCogs}**
- **Contribution Margin**: **${cmVal}**
- **Operating EBITDA**: **${ebitdaVal}**

**Executive Takeaway**:
Your gross unit margins are steady, but net profitability is heavily influenced by ad spend and return transit costs. Auditing landed product sourcing and testing minimum cart thresholds can directly expand EBITDA.`;
  } else if (query.includes('ad') || query.includes('meta') || query.includes('roas') || query.includes('marketing')) {
    analysis = `### 📣 Marketing & ROAS Performance
Based on your **${dateRange}** (${mode}) marketing metrics:

- **Marketing Spend**: **${adSpend}**
- **Blended ROAS**: **${roasVal}**
- **Orders Generated**: **${ordersCount}**

**Executive Takeaway**:
Keep scaling campaigns with healthy POAS (Profit On Ad Spend) above your break-even threshold. Reallocate budget away from adsets where customer acquisition costs (CAC) erode the contribution margin after RTOs.`;
  } else if (query.includes('product') || query.includes('sku') || query.includes('best') || query.includes('driver')) {
    const top = topProducts.slice(0, 3);
    const topList = top.length > 0 
      ? top.map((p, i) => `${i + 1}. **${p.name || p.sku}** — Revenue: **${p.revenue || 'N/A'}**, Orders: **${p.orders || 0}**, Delivery Rate: **${p.deliveryRate || 'N/A'}**`).join('\n')
      : 'Top catalog items are being indexed.';
    analysis = `### 🏆 Top Product Drivers
Here are your leading performers for **${dateRange}**:

${topList}

**Executive Takeaway**:
Prioritize stock availability for top revenue drivers and monitor return rates on fast-growing SKUs to prevent freight bleed.`;
  } else {
    analysis = `### 📊 Executive Store Summary
Here is your high-level overview for **${dateRange}** (${mode}):

- **Orders Received**: **${ordersCount}**
- **Net Delivered Revenue**: **${netRev}**
- **Operating EBITDA / Net Profit**: **${ebitdaVal}**
- **Ad Spend**: **${adSpend}**
- **Blended ROAS**: **${roasVal}**

Ask me any specific question about your margins, logistics, RTOs, or individual SKU economics!`;
  }

  return {
    answer: analysis,
    model: 'local-intelligence-engine',
    isOfflineFallback: true,
    setupHint: 'To enable live AI generation via OpenRouter, set OPENROUTER_API_KEY in your .env file.'
  };
}

/**
 * Main chat completion handler
 */
export async function generateChatResponse({
  message,
  history = [],
  context = {},
  model = null
}) {
  if (!message || typeof message !== 'string' || !message.trim()) {
    throw new Error('Message is required.');
  }

  const trimmedQuery = message.trim();
  const activeModel = model && SUPPORTED_MODELS.some(m => m.id === model)
    ? model
    : getDefaultModel();

  // If OpenRouter API key is not configured, seamlessly return data-grounded offline analysis
  if (!isOpenRouterConfigured()) {
    const fallback = generateOfflineAnalysis(trimmedQuery, context);
    return {
      success: true,
      answer: fallback.answer,
      model: activeModel,
      isConfigured: false,
      isOfflineFallback: true,
      setupHint: fallback.setupHint,
      timestamp: new Date().toISOString()
    };
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const systemPrompt = buildSystemPrompt(context);

  // Format conversational messages array
  const formattedMessages = [
    { role: 'system', content: systemPrompt }
  ];

  // Include valid previous conversation turns (capped at last 6 for token efficiency)
  if (Array.isArray(history)) {
    const recentHistory = history.slice(-6);
    for (const msg of recentHistory) {
      if (msg && (msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string') {
        formattedMessages.push({
          role: msg.role,
          content: msg.content.trim()
        });
      }
    }
  }

  // Add the current user query
  formattedMessages.push({
    role: 'user',
    content: trimmedQuery
  });

  const appUrl = process.env.APP_URL || process.env.PRODUCTION_URL || 'http://localhost:3000';

  // Helper: extract text from an OpenRouter choice, handling string content,
  // array-of-parts content, and falling back to the reasoning field.
  function extractReplyFromChoice(choice) {
    if (!choice?.message) return '';
    const msg = choice.message;

    // 1. Standard string content
    if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
      return msg.content.trim();
    }

    // 2. Array-of-parts content (some models return [{type:'text', text:'...'}])
    if (Array.isArray(msg.content)) {
      const joined = msg.content
        .filter(p => p?.type === 'text' && p?.text)
        .map(p => p.text)
        .join('\n');
      if (joined.trim().length > 0) return joined.trim();
    }

    // 3. Reasoning field — reasoning models may put the answer here
    //    when the token budget was consumed by thinking tokens.
    if (typeof msg.reasoning === 'string' && msg.reasoning.trim().length > 0) {
      return msg.reasoning.trim();
    }

    // 4. reasoning_details array
    if (Array.isArray(msg.reasoning_details)) {
      const joined = msg.reasoning_details
        .filter(r => r?.text)
        .map(r => r.text)
        .join('\n');
      if (joined.trim().length > 0) return joined.trim();
    }

    return '';
  }

  // Helper: make a single OpenRouter completion call
  async function callOpenRouter(modelId, messages, opts = {}) {
    const body = {
      model: modelId,
      messages,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 3000
    };

    // For reasoning models, constrain reasoning effort to prevent
    // thinking tokens from consuming the entire budget.
    if (modelId.includes('nemotron') || modelId.includes('reasoning')) {
      body.reasoning = { effort: 'low' };
    }

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey.trim()}`,
        'HTTP-Referer': appUrl,
        'X-Title': 'LOOMA Commerce Intelligence',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errorText = await res.text();
      let errorJson;
      try { errorJson = JSON.parse(errorText); } catch (e) { errorJson = { message: errorText }; }
      const errorMessage = errorJson?.error?.message || errorJson?.message || `OpenRouter API error (HTTP ${res.status})`;
      throw new Error(errorMessage);
    }

    return res.json();
  }

  // --- Primary model attempt ---
  const FALLBACK_MODELS = [
    'meta-llama/llama-3.1-8b-instruct',
    'deepseek/deepseek-chat',
    'nvidia/nemotron-3-ultra-550b-a55b:free'
  ];

  let data;
  let reply = '';
  let usedModel = activeModel;

  try {
    data = await callOpenRouter(activeModel, formattedMessages);
    reply = extractReplyFromChoice(data.choices?.[0]);
  } catch (primaryErr) {
    console.warn(`[aiService] Primary model (${activeModel}) failed:`, primaryErr.message);
  }

  // --- Fallback: retry with secondary models if primary returned empty ---
  if (!reply) {
    for (const fallbackModel of FALLBACK_MODELS) {
      if (fallbackModel === activeModel) continue;
      try {
        console.log(`[aiService] Primary empty, retrying with fallback: ${fallbackModel}`);
        data = await callOpenRouter(fallbackModel, formattedMessages, { maxTokens: 2000 });
        reply = extractReplyFromChoice(data.choices?.[0]);
        if (reply) {
          usedModel = fallbackModel;
          break;
        }
      } catch (fallbackErr) {
        console.warn(`[aiService] Fallback model (${fallbackModel}) failed:`, fallbackErr.message);
      }
    }
  }

  // --- Last resort: offline analysis engine ---
  if (!reply) {
    console.log('[aiService] All models returned empty. Falling back to offline analysis.');
    const offlineResult = generateOfflineAnalysis(trimmedQuery, context);
    return {
      success: true,
      answer: offlineResult.answer,
      model: 'local-intelligence-engine',
      usage: null,
      isConfigured: true,
      isOfflineFallback: true,
      setupHint: 'AI models returned empty responses. Showing data-grounded analysis from your store metrics.',
      timestamp: new Date().toISOString()
    };
  }

  return {
    success: true,
    answer: reply,
    model: data?.model || usedModel,
    usage: data?.usage || null,
    isConfigured: true,
    isOfflineFallback: false,
    timestamp: new Date().toISOString()
  };
}

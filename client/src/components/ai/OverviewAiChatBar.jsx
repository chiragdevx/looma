import React, { useState, useEffect, useRef } from 'react';
import { 
  Compass,
  Sparkles, 
  Send, 
  Bot, 
  User, 
  Copy, 
  Check, 
  Info, 
  RefreshCw,
  ArrowRight,
  RotateCcw,
  TrendingUp,
  AlertTriangle,
  Megaphone,
  Target,
  History,
  Plus,
  Trash2,
  X,
  MessageSquare,
  Clock
} from 'lucide-react';
import { api } from '../../utils/api';
import { formatIndianCurrency } from '../ui/FinancialValue';
import ProductSelector from '../ProductSelector';
import ChannelSelector from '../ChannelSelector';
import { useGlobalFilters } from '../../context/GlobalFilterContext';

/**
 * Lightweight, safe markdown formatter for AI assistant answers
 */
function MarkdownContent({ content }) {
  if (!content) return null;

  // Split into paragraphs / blocks
  const blocks = content.split(/\n\n+/);

  return (
    <div className="space-y-3 text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        // Blockquote / Tip / Note
        if (trimmed.startsWith('>')) {
          const text = trimmed.replace(/^>\s*/, '');
          return (
            <div 
              key={bIdx} 
              className="p-3 rounded-xl bg-[var(--surface-subtle)] border-l-4 border-[var(--brand-primary)] text-xs text-[var(--text-secondary)] font-medium flex items-start gap-2.5 my-2"
            >
              <Info className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
              <div>{renderInline(text)}</div>
            </div>
          );
        }

        // Headers
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={bIdx} className="text-xs sm:text-sm font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2 mt-3 mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)]" />
              {renderInline(trimmed.replace('### ', ''))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={bIdx} className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight mt-3 mb-1">
              {renderInline(trimmed.replace('## ', ''))}
            </h3>
          );
        }

        // Unordered / Ordered Lists
        const lines = trimmed.split('\n');
        const isList = lines.every(l => /^\s*([*\-•]|\d+\.)\s+/.test(l));

        if (isList) {
          return (
            <ul key={bIdx} className="space-y-1.5 my-2 pl-1">
              {lines.map((line, lIdx) => {
                const cleanLine = line.replace(/^\s*([*\-•]|\d+\.)\s+/, '');
                return (
                  <li key={lIdx} className="flex items-start gap-2 text-xs sm:text-sm text-[var(--text-secondary)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)] mt-1.5 shrink-0" />
                    <span>{renderInline(cleanLine)}</span>
                  </li>
                );
              })}
            </ul>
          );
        }

        // Regular paragraph with potential single newlines
        return (
          <p key={bIdx} className="text-xs sm:text-sm text-[var(--text-secondary)] font-medium">
            {lines.map((line, lIdx) => (
              <React.Fragment key={lIdx}>
                {renderInline(line)}
                {lIdx < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Parses bold, code, and inline formatting
 */
function renderInline(text) {
  if (!text) return null;
  const parts = [];
  const regex = /(\*\*.*?\*\*|`.*?`)/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.substring(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={match.index} className="font-bold text-[var(--text-primary)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={match.index} className="font-mono text-[11px] bg-[var(--surface-subtle)] text-[var(--brand-primary)] px-1.5 py-0.5 rounded border border-[var(--border)] font-semibold">
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex));
  }

  return parts.length > 0 ? parts : text;
}

const DEFAULT_SUGGESTIONS = [
  { 
    label: 'Net Margin & EBITDA', 
    category: 'Financial Health',
    query: 'What is our net operating EBITDA margin and contribution margin this period?',
    icon: TrendingUp,
    bgClass: 'bg-emerald-500/10 dark:bg-emerald-500/20',
    textClass: 'text-emerald-600 dark:text-emerald-400'
  },
  { 
    label: 'High RTO Leakage', 
    category: 'Logistics Risk',
    query: 'Which products have high RTO rates and how much is reverse freight costing us?',
    icon: AlertTriangle,
    bgClass: 'bg-amber-500/10 dark:bg-amber-500/20',
    textClass: 'text-amber-600 dark:text-amber-400'
  },
  { 
    label: 'Meta ROAS & Spend', 
    category: 'Marketing ROI',
    query: 'Analyze our Meta advertising spend, blended ROAS, and customer acquisition efficiency.',
    icon: Megaphone,
    bgClass: 'bg-sky-500/10 dark:bg-sky-500/20',
    textClass: 'text-sky-600 dark:text-sky-400'
  },
  { 
    label: 'Top Profit Drivers', 
    category: 'Unit Economics',
    query: 'What are our top 3 products driving revenue and net margin this period?',
    icon: Target,
    bgClass: 'bg-purple-500/10 dark:bg-purple-500/20',
    textClass: 'text-purple-600 dark:text-purple-400'
  }
];

export default function OverviewAiChatBar({ 
  overviewData = {}, 
  isLoadingData = false,
  filterParams = {} 
}) {
  const { 
    selectedSku = 'ALL', 
    setSelectedSku, 
    selectedChannel = 'all', 
    setSelectedChannel 
  } = useGlobalFilters();

  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [isConfigured, setIsConfigured] = useState(true);

  // Session & Chat History state
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [activeSessionTitle, setActiveSessionTitle] = useState('');
  const [savedSessions, setSavedSessions] = useState([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSavingSession, setIsSavingSession] = useState(false);

  const inputRef = useRef(null);
  const messagesEndRef = useRef(null);

  // Load saved sessions on mount
  const loadSavedSessions = async () => {
    try {
      setIsLoadingHistory(true);
      const res = await api.getAiChatSessions();
      if (res?.success && Array.isArray(res.sessions)) {
        setSavedSessions(res.sessions);
      }
    } catch (err) {
      console.error('Failed to load chat history sessions:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadSavedSessions();
  }, []);

  // Keyboard shortcut: Escape dismisses history drawer
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isHistoryOpen) {
        setIsHistoryOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isHistoryOpen]);

  // Fetch AI status on mount
  useEffect(() => {
    let isMounted = true;
    api.getAiStatus()
      .then(res => {
        if (!isMounted) return;
        setIsConfigured(Boolean(res?.isConfigured));
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  // Auto-scroll chat to bottom on new messages
  useEffect(() => {
    if (messages.length > 0 && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading]);

  // Build real-time financial context from current view
  const buildContextSnapshot = () => {
    const currentChan = (selectedChannel || overviewData?.channel || 'all').toLowerCase();
    const currentSku = selectedSku || 'ALL';

    // 1. Shopify Commerce Scope
    if (currentChan === 'shopify') {
      const kpis = overviewData?.kpis || {};
      const prods = (overviewData?.productRanking || []).slice(0, 5).map(p => ({
        sku: p.sku || 'N/A',
        name: p.productName || p.name || p.sku,
        orders: p.orders || 0,
        revenue: formatIndianCurrency(p.grossSales || p.revenue || 0),
        deliveryRate: 'N/A',
        margin: 'N/A'
      }));

      return {
        dateRange: filterParams?.preset ? `${filterParams.preset} (${filterParams.startDate || ''} to ${filterParams.endDate || ''})` : 'Active Date Filter',
        mode: 'Shopify Commerce (Sales Truth)',
        selectedChannel: 'Shopify (Commerce)',
        selectedProduct: currentSku !== 'ALL' ? currentSku : 'All Products',
        kpis: {
          'Gross Placed GMV': formatIndianCurrency(kpis.grossSales || kpis.merchandiseSubtotal || 0),
          'Total Orders Placed': kpis.totalOrders || 0,
          'Total Units Placed': kpis.totalUnits || 0,
          'Average Order Value (AOV)': formatIndianCurrency(kpis.aov || 0),
          'COD Orders': `${kpis.codOrders || 0} (${kpis.codRatio || 0}%)`,
          'Prepaid Orders': `${kpis.prepOrders || 0} (${kpis.prepRatio || 0}%)`,
          'COD Placed GMV': formatIndianCurrency(kpis.codGmv || 0),
          'Prepaid Placed GMV': formatIndianCurrency(kpis.prepGmv || 0)
        },
        topProducts: prods,
        logisticsHealth: { 'Channel Focus': 'Direct Commerce Orders' },
        alerts: overviewData?.alerts || []
      };
    }

    // 2. Fulfillment scope
    if (currentChan === 'shiprocket') {
      const kpis = overviewData?.kpis || {};
      const sourceNames = (overviewData?.fulfillmentCoverage || []).filter(source => source.available).map(source => source.name);
      const rateLabel = value => value == null ? 'Unavailable' : `${value}%`;
      return {
        dateRange: filterParams?.preset ? `${filterParams.preset} (${filterParams.startDate || ''} to ${filterParams.endDate || ''})` : 'Active Date Filter',
        mode: 'Fulfillment Truth',
        selectedChannel: 'Fulfillment (Overview)',
        selectedProduct: currentSku !== 'ALL' ? currentSku : 'All Products',
        kpis: {
          'Fulfillment Sources': sourceNames.join(', ') || 'Not Available',
          'Parcels Dispatched': kpis.totalShipments ?? 'Unavailable',
          'Delivered': kpis.deliveredShipments ?? 'Unavailable',
          'Delivery Rate': rateLabel(kpis.deliveryRate),
          'RTO Rate': rateLabel(kpis.rtoRate),
          'Delivery Exceptions': kpis.ndrShipments ?? 'Unavailable',
          'Verified Courier Charges': kpis.totalFreight == null ? 'Unavailable' : formatIndianCurrency(kpis.totalFreight),
          'Courier Charge Coverage': overviewData?.freightCoverage ?? (kpis.totalFreight == null ? 'Unavailable' : 'Verified')
        },
        topProducts: [],
        logisticsHealth: {
          'Delivery Rate': rateLabel(kpis.deliveryRate),
          'RTO Rate': rateLabel(kpis.rtoRate),
          'NDR Count': kpis.ndrShipments ?? 'Unavailable'
        },
        alerts: overviewData?.alerts || []
      };
    }

    // 3. Meta Ads Marketing Scope
    if (currentChan === 'marketing') {
      const kpis = overviewData?.kpis || {};
      return {
        dateRange: filterParams?.preset ? `${filterParams.preset} (${filterParams.startDate || ''} to ${filterParams.endDate || ''})` : 'Active Date Filter',
        mode: 'Meta Ads (Marketing Truth)',
        selectedChannel: 'Meta Ads (Marketing)',
        selectedProduct: currentSku !== 'ALL' ? currentSku : 'All Products',
        kpis: {
          'Meta Ad Spend': formatIndianCurrency(kpis.metaSpend || kpis.totalSpend || 0),
          'Blended ROAS': `${kpis.blendedRoas || kpis.roas || 0}x`,
          'Total Ad Impressions': (kpis.impressions || 0).toLocaleString(),
          'Total Ad Clicks': (kpis.clicks || 0).toLocaleString(),
          'Cost Per Click (CPC)': formatIndianCurrency(kpis.cpc || 0),
          'Click-Through Rate (CTR)': `${kpis.ctr || 0}%`
        },
        topProducts: [],
        logisticsHealth: { 'Channel Focus': 'Advertising Attribution' },
        alerts: overviewData?.alerts || []
      };
    }

    // 4. Unified Overview Scope
    const portfolio = overviewData?.actualPortfolio || overviewData?.kpiStrip?.actual || {};
    const leaderboard = overviewData?.actualLeaderboard || [];

    const { commerce, advertising, logistics } = overviewData?.dataAvailability || {};
    const fulfillment = overviewData?.fulfillment;
    const freightAvailable = logistics !== false && !fulfillment?.hasUnverifiedCosts;
    const operatingResultsAvailable = commerce !== false && advertising !== false && freightAvailable;
    const money = value => formatIndianCurrency(value, { fallback: 'Not Available' });
    const percentage = value => value == null ? 'Not Available' : `${value}%`;

    const placedOrders = commerce === false ? null : portfolio.orderEventCounts?.placedOrders ?? portfolio.ordersReceived;
    const netRevenue = commerce === false || logistics === false ? null : portfolio.actualNetRevenue ?? portfolio.netSalesActivity;
    const cogs = commerce === false || logistics === false ? null : portfolio.netCogsActivity ?? portfolio.actualCogs;
    const freight = freightAvailable ? portfolio.actualLogistics : null;
    const adSpend = advertising === false ? null : portfolio.actualMetaSpend ?? portfolio.marketingSpend ?? portfolio.metaSpend;
    const ebitda = operatingResultsAvailable ? portfolio.liveOperatingEbitda ?? portfolio.operatingEbitda : null;
    const marginPct = operatingResultsAvailable ? portfolio.liveOperatingMargin : null;
    const roasVal = advertising === false || netRevenue == null ? null : portfolio.actualRoas;

    const outcomes = fulfillment?.sourcePopulation;
    const delEvents = outcomes?.deliveredOrders ?? portfolio.orderEventCounts?.deliveredOrders;
    const rtoEvents = outcomes?.returnedOrders ?? portfolio.orderEventCounts?.finalRtoOrders;
    const terminalOrders = delEvents == null || rtoEvents == null ? 0 : delEvents + rtoEvents;
    const hasObservedRate = logistics !== false && terminalOrders > 0;
    const observedDelRate = hasObservedRate ? (delEvents / terminalOrders * 100).toFixed(1) : null;
    const observedRtoRate = hasObservedRate ? (rtoEvents / terminalOrders * 100).toFixed(1) : null;

    const topProducts = leaderboard.slice(0, 10).map(p => {
      const del = Number(p.deliveredEvents ?? p.deliveredOrders ?? 0);
      const rto = Number(p.finalRtoEvents ?? p.rtoOrders ?? 0);
      const totalTerm = del + rto;
      const skuDeliveryRate = logistics !== false && totalTerm > 0 ? (del / totalTerm * 100).toFixed(1) : null;
      const skuMargin = operatingResultsAvailable ? p.liveOperatingMargin ?? p.liveCm3Margin : null;

      return {
        sku: p.sku || 'N/A',
        name: p.productName || p.name || p.sku,
        orders: commerce === false ? 'Not Available' : p.ordersReceived ?? p.orders ?? 'Not Available',
        revenue: money(commerce === false || logistics === false ? null : p.actualNetRevenue ?? p.deliveredNetRevenue ?? p.netSalesActivity),
        deliveryRate: percentage(skuDeliveryRate),
        margin: percentage(skuMargin)
      };
    });

    return {
      dateRange: filterParams?.preset ? `${filterParams.preset} (${filterParams.startDate || ''} to ${filterParams.endDate || ''})` : 'Active Date Filter',
      mode: 'Live Actuals (Event Ledger)',
      selectedChannel: 'All Channels (Unified)',
      selectedProduct: currentSku !== 'ALL' ? currentSku : 'All Products',
      kpis: {
        'Orders Placed / Received': placedOrders ?? 'Not Available',
        'Net Delivered Revenue': money(netRevenue),
        'Landed Net COGS': money(cogs),
        'Logistics & Freight': money(freight),
        'Marketing Ad Spend': money(adSpend),
        'Operating Net EBITDA': money(ebitda),
        'Operating Margin %': percentage(marginPct),
        'Blended ROAS': roasVal == null ? 'Not Available' : `${roasVal}x`
      },
      topProducts,
      logisticsHealth: {
        'Delivery Rate': percentage(observedDelRate),
        'RTO Rate': percentage(observedRtoRate),
        'NDR Recovery Rate': percentage(!fulfillment && logistics !== false ? overviewData?.projected?.assumptions?.autoNdrRecoveryPct : null)
      },
      alerts: overviewData?.alerts || []
    };
  };

  const handleSendMessage = async (textToSend = null) => {
    const userQuery = (textToSend || query).trim();
    if (!userQuery || isLoading) return;

    const newMessages = [
      ...messages,
      { role: 'user', content: userQuery, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    ];

    setMessages(newMessages);
    setQuery('');
    setIsLoading(true);

    try {
      const contextSnapshot = buildContextSnapshot();
      const historyTurns = messages.map(m => ({ role: m.role, content: m.content }));

      const res = await api.sendAiChatMessage({
        message: userQuery,
        history: historyTurns,
        context: { ...contextSnapshot, reportFilters: filterParams }
      });

      if (res?.success) {
        const assistantMsg = {
          role: 'assistant',
          content: res.answer,
          model: res.model,
          resolvedTimeframe: res.resolvedTimeframe,
          isDynamicallyResolved: res.isDynamicallyResolved,
          isOfflineFallback: res.isOfflineFallback,
          setupHint: res.setupHint,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        const updatedMessages = [...newMessages, assistantMsg];
        setMessages(updatedMessages);

        if (res.isConfigured !== undefined) {
          setIsConfigured(res.isConfigured);
        }

        // Auto-save conversation to user's LOOMA account
        try {
          const firstUserTurn = updatedMessages.find(m => m.role === 'user');
          const titleToSave = activeSessionTitle || (firstUserTurn?.content?.trim().slice(0, 50) || 'Financial Analysis Session');
          const saveRes = await api.saveAiChatSession({
            id: activeSessionId,
            title: titleToSave,
            messages: updatedMessages,
            channel: selectedChannel,
            sku: selectedSku
          });
          if (saveRes?.success && saveRes?.session?.id) {
            setActiveSessionId(saveRes.session.id);
            setActiveSessionTitle(saveRes.session.title);
            loadSavedSessions();
          }
        } catch (saveErr) {
          console.warn('Auto-save chat session failed:', saveErr);
        }
      } else {
        throw new Error(res?.error || 'Failed to receive AI response');
      }
    } catch (err) {
      setMessages([
        ...newMessages,
        {
          role: 'assistant',
          content: `⚠️ **Unable to complete AI query**: ${err.message || 'Network error'}. Please check your OpenRouter configuration.`,
          isError: true,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (text, idx) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleNewChat = async () => {
    // If there's an ongoing chat with messages, save it to the account before clearing
    if (messages.length > 0) {
      try {
        setIsSavingSession(true);
        const firstUserTurn = messages.find(m => m.role === 'user');
        const fallbackTitle = firstUserTurn?.content
          ? (firstUserTurn.content.trim().length > 50 ? firstUserTurn.content.trim().slice(0, 47) + '...' : firstUserTurn.content.trim())
          : 'Financial Analysis Session';

        await api.saveAiChatSession({
          id: activeSessionId,
          title: activeSessionTitle || fallbackTitle,
          messages,
          channel: selectedChannel,
          sku: selectedSku
        });
        await loadSavedSessions();
      } catch (err) {
        console.warn('Auto-save on new chat failed:', err);
      } finally {
        setIsSavingSession(false);
      }
    }

    // Reset active session state for a fresh new conversation
    setActiveSessionId(null);
    setActiveSessionTitle('');
    setMessages([]);
    setQuery('');
    setIsHistoryOpen(false);
  };

  const handleSelectSession = async (session) => {
    try {
      setIsLoading(true);
      const res = await api.getAiChatSession(session.id);
      if (res?.success && res?.session) {
        setActiveSessionId(res.session.id);
        setActiveSessionTitle(res.session.title || session.title);
        setMessages(res.session.messages || []);
        if (res.session.channel && res.session.channel !== selectedChannel) {
          setSelectedChannel(res.session.channel);
        }
        if (res.session.sku && res.session.sku !== selectedSku) {
          setSelectedSku(res.session.sku);
        }
        setIsHistoryOpen(false);
      }
    } catch (err) {
      console.error('Failed to load selected session:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteSession = async (e, sessionId) => {
    e.stopPropagation();
    try {
      await api.deleteAiChatSession(sessionId);
      setSavedSessions(prev => prev.filter(s => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setActiveSessionTitle('');
        setMessages([]);
      }
    } catch (err) {
      console.error('Failed to delete session:', err);
    }
  };

  const formatSessionTime = (dateStr) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const isYesterday = d.toDateString() === yesterday.toDateString();

      const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (isToday) return `Today, ${timeStr}`;
      if (isYesterday) return `Yesterday, ${timeStr}`;
      return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
    } catch (e) {
      return dateStr;
    }
  };

  const renderHistoryDrawer = () => {
    if (!isHistoryOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex justify-end animate-in fade-in duration-200">
        {/* Backdrop */}
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
          onClick={() => setIsHistoryOpen(false)}
        />

        {/* Slide-over Panel */}
        <div className="relative w-full max-w-sm sm:max-w-md bg-[var(--surface)] border-l border-[var(--border)] shadow-2xl h-full flex flex-col z-10 animate-in slide-in-from-right duration-200">
          {/* Header */}
          <div className="p-4 border-b border-[var(--border)] flex items-center justify-between gap-3 bg-[var(--surface-raised)]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                <History className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)] font-display">Chat History</h2>
                <p className="text-[11px] text-[var(--text-muted)] font-medium">
                  {savedSessions.length} {savedSessions.length === 1 ? 'saved conversation' : 'saved conversations'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleNewChat}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-semibold transition active:scale-[0.98] shadow-xs cursor-pointer"
                title="Start a fresh conversation"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setIsHistoryOpen(false)}
                className="p-1.5 rounded-xl hover:bg-[var(--hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                title="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Session List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {isLoadingHistory ? (
              <div className="flex flex-col items-center justify-center py-16 text-xs text-[var(--text-muted)] gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-[var(--brand-primary)]" />
                <span>Loading your saved chats...</span>
              </div>
            ) : savedSessions.length === 0 ? (
              <div className="text-center py-16 px-4">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h3 className="text-xs font-bold text-[var(--text-primary)]">No Saved Chats Yet</h3>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1.5 max-w-xs mx-auto leading-relaxed">
                  Your conversations with LOOMA AI will be automatically saved here in your account.
                </p>
              </div>
            ) : (
              savedSessions.map((sess) => {
                const isActive = sess.id === activeSessionId;
                return (
                  <div
                    key={sess.id}
                    onClick={() => handleSelectSession(sess)}
                    className={`group relative p-3 rounded-2xl border transition-all cursor-pointer flex flex-col gap-1.5 ${
                      isActive
                        ? 'bg-[var(--brand-primary)]/5 border-[var(--brand-primary)]/40 shadow-xs'
                        : 'bg-[var(--surface)] hover:bg-[var(--hover)] border-[var(--border)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-[var(--text-primary)] line-clamp-1 group-hover:text-[var(--brand-primary)] transition-colors">
                        {sess.title}
                      </h4>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteSession(e, sess.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition shrink-0 cursor-pointer"
                        title="Delete conversation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {sess.lastMessage && (
                      <p className="text-[11px] text-[var(--text-secondary)] line-clamp-1 font-medium">
                        {sess.lastMessage}
                      </p>
                    )}

                    <div className="flex items-center gap-2 mt-1 text-[10px] font-mono text-[var(--text-muted)] flex-wrap">
                      {sess.channel && sess.channel !== 'all' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)] font-bold text-[var(--brand-primary)]">
                          {sess.channel.toUpperCase()}
                        </span>
                      )}
                      {sess.sku && sess.sku !== 'ALL' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)] font-bold text-amber-500">
                          {sess.sku}
                        </span>
                      )}
                      <span>{sess.messageCount} {sess.messageCount === 1 ? 'msg' : 'msgs'}</span>
                      <span>•</span>
                      <span>{formatSessionTime(sess.updated_at || sess.created_at)}</span>
                      {isActive && (
                        <span className="ml-auto text-[9px] font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-1.5 py-0.5 rounded-md">
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  };

  const formattedPreset = filterParams?.preset 
    ? filterParams.preset.replace('_', ' ').toUpperCase() 
    : 'LAST 30 DAYS';

  // 1. EMPTY STATE: Hero with 2x2 Suggestion Cards
  if (messages.length === 0) {
    return (
      <>
        <div className="w-full max-w-4xl mx-auto flex flex-col items-center justify-center py-8 sm:py-12 md:py-16 px-4 animate-in fade-in duration-300">
          {/* Glowing Brand Icon */}
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white shadow-[0_0_30px_rgba(16,185,129,0.25)] border border-emerald-400/30 mb-5 transition-transform hover:scale-105 duration-200">
            <MessageSquare className="w-7 h-7" />
          </div>

          {/* Hero Title & Subtitle */}
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)] font-display text-center">
            LOOMA Chat
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] text-center max-w-lg font-medium mt-2 leading-relaxed">
            Ask natural-language questions grounded in your store's live financial ledger, unit margins, and marketing attribution.
          </p>

          {/* Live Grounding & Range Status */}
          <div className="flex items-center gap-2 mt-4 mb-6 flex-wrap justify-center">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] shadow-2xs">
              <span className={`w-2 h-2 rounded-full ${isLoadingData ? 'bg-amber-500 animate-ping' : 'bg-emerald-500 animate-pulse'}`} />
              <span>{isLoadingData ? 'Syncing Context...' : 'Live Ledger Grounded'}</span>
            </span>
            {selectedChannel !== 'all' && (
              <span className="text-[11px] font-mono font-bold text-[var(--brand-primary)] bg-[var(--surface)] border border-[var(--border)] px-2.5 py-1 rounded-full">
                Channel: {selectedChannel.toUpperCase()}
              </span>
            )}
            {selectedSku !== 'ALL' && (
              <span className="text-[11px] font-mono font-bold text-amber-500 bg-[var(--surface)] border border-[var(--border)] px-2.5 py-1 rounded-full">
                SKU: {selectedSku}
              </span>
            )}
            <span className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-[var(--border)] px-2.5 py-1 rounded-full">
              {formattedPreset}
            </span>
          </div>

          {/* Scoped Controls: Product Selector & Channel Selector & History */}
          <div className="w-full max-w-3xl flex items-center justify-between gap-2.5 mb-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <ProductSelector className="shrink-0" />
              <ChannelSelector className="shrink-0" />
              <button
                type="button"
                onClick={() => setIsHistoryOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all shadow-2xs active:scale-[0.98] cursor-pointer"
                title="View saved chat history in LOOMA account"
              >
                <History className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>History</span>
                {savedSessions.length > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                    {savedSessions.length}
                  </span>
                )}
              </button>
            </div>
            {(selectedSku !== 'ALL' || (selectedChannel && selectedChannel !== 'all')) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedSku('ALL');
                  setSelectedChannel('all');
                }}
                className="text-[11px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--hover)] transition flex items-center gap-1 shadow-2xs active:scale-95 cursor-pointer"
                title="Reset product and channel filters"
              >
                <span>✕</span>
                <span>Reset scope</span>
              </button>
            )}
          </div>

        {/* Centerpiece Input Bar */}
        <form 
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="w-full max-w-3xl relative flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--brand-primary)]/70 focus-within:ring-2 focus-within:ring-[var(--focus-ring)] rounded-2xl p-2 sm:p-2.5 shadow-md transition-all duration-200"
        >
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask LOOMA AI anything about your net profit, RTOs, ad spend, or top SKUs..."
            className="flex-1 bg-transparent text-xs sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none px-3 py-1.5 min-w-0 font-medium"
            disabled={isLoading}
            autoFocus
          />

          {/* Send CTA */}
          <button
            type="submit"
            disabled={!query.trim() || isLoading}
            className={`p-2.5 rounded-xl transition-all shrink-0 flex items-center justify-center ${
              query.trim() && !isLoading
                ? 'bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white shadow-xs active:scale-[0.94]'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] opacity-50 cursor-not-allowed'
            }`}
            title="Submit question"
          >
            {isLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>

        {/* 2x2 Suggestion Prompt Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-3xl w-full mt-6">
          {DEFAULT_SUGGESTIONS.map((item, sIdx) => {
            const Icon = item.icon;
            return (
              <button
                key={sIdx}
                type="button"
                onClick={() => handleSendMessage(item.query)}
                disabled={isLoading}
                className="group text-left p-4 rounded-2xl bg-[var(--surface)] hover:bg-[var(--surface-raised)] border border-[var(--border)] hover:border-[var(--brand-primary)]/50 shadow-2xs hover:shadow-md transition-all duration-200 active:scale-[0.99] flex flex-col justify-between gap-2.5 relative overflow-hidden"
              >
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <div className={`w-7 h-7 rounded-lg ${item.bgClass} ${item.textClass} flex items-center justify-center shrink-0`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                      {item.category}
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] transition-colors">
                    {item.label}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2 leading-relaxed font-medium">
                    {item.query}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      {renderHistoryDrawer()}
    </>
  );
}

// 2. CONVERSATIONAL STREAM VIEW
return (
  <>
    <div className="w-full max-w-4xl mx-auto flex flex-col flex-1 pb-4 animate-in fade-in duration-200">
      {/* Top Sticky Header: Branding & Reset */}
      <div className="sticky top-0 z-10 backdrop-blur-md bg-[var(--app-bg)]/90 border-b border-[var(--border)] py-3 px-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white shadow-xs">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-xs sm:text-sm tracking-tight text-[var(--text-primary)] font-display">
                LOOMA Chat
              </span>
              <span className="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[var(--surface)] text-[var(--brand-primary)] border border-[var(--border)]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Grounded
              </span>
            </div>
          </div>
        </div>

        {/* Actions: Selectors & History & New Chat */}
        <div className="flex items-center gap-2 flex-wrap">
          <ProductSelector className="shrink-0" />
          <ChannelSelector className="shrink-0" />
          {/* History Drawer Button */}
          <button
            type="button"
            onClick={() => setIsHistoryOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all active:scale-[0.98] shadow-2xs cursor-pointer"
            title="View saved chat history in LOOMA account"
          >
            <History className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            <span>History</span>
            {savedSessions.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border)]">
                {savedSessions.length}
              </span>
            )}
          </button>
          {/* New Chat Button */}
          <button
            type="button"
            onClick={handleNewChat}
            disabled={isSavingSession}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all active:scale-[0.98] shadow-2xs cursor-pointer"
            title="Save current chat and start new conversation"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isSavingSession ? 'animate-spin' : ''}`} />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Message Timeline */}
      <div className="space-y-5 py-6 px-2 flex-1">
        {messages.map((msg, idx) => (
          <div 
            key={idx} 
            className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {msg.role === 'assistant' && (
              <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-xs">
                <Bot className="w-4 h-4" />
              </div>
            )}

            <div 
              className={`rounded-2xl text-xs sm:text-sm transition-all ${
                msg.role === 'user'
                  ? 'bg-[var(--brand-primary)] text-white ml-auto shadow-xs font-medium rounded-tr-xs px-4 py-3 max-w-[85%] sm:max-w-[75%]'
                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] shadow-sm rounded-tl-xs p-5 max-w-[92%] sm:max-w-[85%] space-y-3'
              }`}
            >
              {msg.role === 'user' ? (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              ) : (
                <>
                  <MarkdownContent content={msg.content} />
                  
                  {/* Assistant Footer Info & Actions */}
                  <div className="pt-3 mt-3 border-t border-[var(--border)] flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] flex-wrap">
                    <div className="flex items-center gap-2">
                      {msg.resolvedTimeframe && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-mono font-semibold px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--brand-primary)]">
                          <Clock className="w-2.5 h-2.5" />
                          <span>{msg.resolvedTimeframe}</span>
                        </span>
                      )}
                      <span>{msg.timestamp}</span>
                    </div>


                    <button
                      type="button"
                      onClick={() => handleCopy(msg.content, idx)}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-[var(--hover)] text-[var(--text-secondary)] transition-colors active:scale-[0.98]"
                      title="Copy response"
                    >
                      {copiedIndex === idx ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-500 font-bold">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {msg.isOfflineFallback && (
                    <div className="mt-2 text-[10px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200 dark:border-amber-900/50 flex items-center justify-between">
                      <span>Offline Ledger Intelligence active. To connect to OpenRouter live, set <code className="font-mono font-bold">OPENROUTER_API_KEY</code> in <code className="font-mono">.env</code>.</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {msg.role === 'user' && (
              <div className="w-7 h-7 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)] shrink-0 mt-0.5 shadow-xs">
                <User className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex gap-3 justify-start items-center text-xs text-[var(--text-muted)]">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white shrink-0 shadow-xs">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl px-4 py-3 flex items-center gap-2 shadow-xs">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[var(--brand-primary)]" />
              <span className="font-mono text-xs">Analyzing store economics & ledger data...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Sticky Bottom Input Area */}
      <div className="sticky bottom-0 z-10 backdrop-blur-md bg-[var(--app-bg)]/90 border-t border-[var(--border)] pt-2.5 pb-2 px-2 space-y-2">
        {/* Quick Follow-up Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1 text-xs">
          <span className="text-[10px] font-bold text-[var(--text-muted)] shrink-0 hidden sm:inline uppercase font-mono">
            Follow-up:
          </span>
          {DEFAULT_SUGGESTIONS.map((item, sIdx) => (
            <button
              key={sIdx}
              type="button"
              onClick={() => handleSendMessage(item.query)}
              disabled={isLoading}
              className="px-2.5 py-1 rounded-xl bg-[var(--surface)] hover:bg-[var(--hover)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all shrink-0 active:scale-[0.98] flex items-center gap-1 shadow-2xs"
            >
              <span>💡</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {/* Text Input Form */}
        <form 
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="relative flex items-center gap-2 bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--brand-primary)]/70 focus-within:ring-2 focus-within:ring-[var(--focus-ring)] rounded-2xl p-2 sm:p-2.5 shadow-sm transition-all duration-200"
        >
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask a follow-up question about your numbers..."
            className="flex-1 bg-transparent text-xs sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none px-3 py-1.5 min-w-0 font-medium"
            disabled={isLoading}
          />

          <button
            type="submit"
            disabled={!query.trim() || isLoading}
            className={`p-2.5 rounded-xl transition-all shrink-0 flex items-center justify-center ${
              query.trim() && !isLoading
                ? 'bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white shadow-xs active:scale-[0.94]'
                : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] opacity-50 cursor-not-allowed'
            }`}
            title="Send message"
          >
            {isLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
    {renderHistoryDrawer()}
  </>
);
}

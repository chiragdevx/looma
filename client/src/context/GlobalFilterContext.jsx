import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const GlobalFilterContext = createContext();

export const PATH_TO_SECTION = {
  '/': 'chat',
  '/chat': 'chat',
  '/overview': 'chat',
  '/pnl': 'pnl',
  '/channels': 'channels',
  '/shopify': 'shopify',
  '/products': 'products',
  '/delivery-rates': 'delivery-rates',
  '/delivery': 'delivery-rates',
  '/shiprocket': 'shiprocket',
  '/marketing': 'marketing',
  '/ads': 'marketing',
  '/ad-canvas': 'ad-canvas',
  '/canvas': 'ad-canvas',
  '/product-360': 'product-360',
  '/costs': 'costs',
  '/manual-costs': 'costs',
  '/data-health': 'data-health',
  '/settled-projected': 'settled-projected',
  '/system-catalog': 'connections',
  '/catalog': 'products',
  '/system-settings': 'settings',
  '/settings': 'settings',
  '/connections': 'connections',
  '/team': 'team',
  '/invite': 'invite'
};

export const SECTION_TO_PATH = {
  'chat': '/chat',
  'overview': '/chat',
  'pnl': '/pnl',
  'channels': '/channels',
  'shopify': '/shopify',
  'products': '/products',
  'catalog': '/products',
  'delivery-rates': '/delivery-rates',
  'delivery': '/delivery-rates',
  'shiprocket': '/shiprocket',
  'marketing': '/marketing',
  'ads': '/marketing',
  'ad-canvas': '/ad-canvas',
  'product-360': '/product-360',
  'costs': '/costs',
  'manual-costs': '/costs',
  'data-health': '/data-health',
  'settled-projected': '/settled-projected',
  'system-settings': '/settings',
  'settings': '/settings',
  'connections': '/connections',
  'team': '/team',
  'invite': '/invite'
};

export function getKolkataDateString(d = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', { 
    timeZone: 'Asia/Kolkata', 
    year: 'numeric', 
    month: '2-digit', 
    day: '2-digit' 
  });
    return formatter.format(d); // Guaranteed "YYYY-MM-DD"
}

export function isRollingPreset(preset) {
  const p = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');
  return ['last7d', '7d', 'last14d', '14d', 'last28d', '28d', 'last30d', '30d', 'last90d', '90d', 'thisweek', 'thismonth'].includes(p);
}

export function resolveClientDateRange(preset, includeToday = true) {
  const todayStr = getKolkataDateString();
  const [year, month, day] = todayStr.split('-').map(Number);
  const kolkataDate = new Date(Date.UTC(year, month - 1, day));

  const yDate = new Date(kolkataDate);
  yDate.setUTCDate(yDate.getUTCDate() - 1);
  const yesterdayStr = yDate.toISOString().split('T')[0];

  let start = todayStr;
  let end = todayStr;

  const p = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');

  if (p === 'today') {
    start = todayStr;
    end = todayStr;
  } else if (p === 'yesterday') {
    start = yesterdayStr;
    end = yesterdayStr;
  } else if (p === 'todayyesterday' || p === 'today+yesterday') {
    start = yesterdayStr;
    end = todayStr;
  } else if (p === 'last7d' || p === '7d' || p === 'last7days') {
    if (includeToday) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 6);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 6);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last14d' || p === '14d' || p === 'last14days') {
    if (includeToday) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 13);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 13);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last28d' || p === '28d' || p === 'last28days') {
    if (includeToday) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 27);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 27);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last30d' || p === '30d' || p === 'last30days') {
    if (includeToday) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 29);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 29);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last90d' || p === '90d' || p === 'last90days' || p === 'last90' || p === '90') {
    if (includeToday) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 89);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 89);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'thisweek') {
    const d = new Date(kolkataDate);
    const dayOfWeek = d.getUTCDay();
    const distanceToMonday = dayOfWeek === 0 ? 6 : (dayOfWeek - 1);
    d.setUTCDate(d.getUTCDate() - distanceToMonday);
    start = d.toISOString().split('T')[0];
    if (includeToday) {
      end = todayStr;
    } else {
      end = (dayOfWeek === 1) ? start : yesterdayStr; // If Monday and exclude today, end = start
    }
  } else if (p === 'lastweek') {
    const d = new Date(kolkataDate);
    const dayOfWeek = d.getUTCDay();
    const distanceToMonday = dayOfWeek === 0 ? 6 : (dayOfWeek - 1);
    const lastSunday = new Date(d);
    lastSunday.setUTCDate(d.getUTCDate() - distanceToMonday - 1);
    const lastMonday = new Date(lastSunday);
    lastMonday.setUTCDate(lastSunday.getUTCDate() - 6);
    start = lastMonday.toISOString().split('T')[0];
    end = lastSunday.toISOString().split('T')[0];
  } else if (p === 'thismonth') {
    const s = new Date(Date.UTC(year, month - 1, 1));
    start = s.toISOString().split('T')[0];
    if (includeToday) {
      end = todayStr;
    } else {
      end = (day === 1) ? start : yesterdayStr;
    }
  } else if (p === 'lastmonth') {
    const s = new Date(Date.UTC(year, month - 2, 1));
    const e = new Date(Date.UTC(year, month - 1, 0));
    start = s.toISOString().split('T')[0];
    end = e.toISOString().split('T')[0];
  } else if (p === 'all' || p === 'maximum' || p === 'max') {
    start = '2024-01-01';
    end = todayStr;
  }
  return { start, end };
}

function getInitialUrlState() {
  if (typeof window === 'undefined') {
    return {
      section: 'overview',
      preset: 'last_30d',
      startDate: null,
      endDate: null,
      sku: 'ALL',
      includeToday: true
    };
  }

  const rawPath = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
  const hashPath = window.location.hash ? window.location.hash.replace(/^#\/?/, '/').toLowerCase().replace(/\/$/, '') : '';
  
  let section = PATH_TO_SECTION[rawPath] || (hashPath ? PATH_TO_SECTION[hashPath] : null);

  const params = new URLSearchParams(window.location.search);

  // If path is '/channels', resolve exact truth from query param or localStorage
  if (section === 'channels') {
    const tabParam = params.get('tab');
    if (tabParam && ['marketing', 'ads', 'shiprocket', 'shopify'].includes(tabParam)) {
      section = tabParam === 'ads' ? 'marketing' : tabParam;
    } else {
      try {
        const savedTab = localStorage.getItem('looma_channel_tab');
        if (savedTab && ['marketing', 'shiprocket', 'shopify'].includes(savedTab)) {
          section = savedTab;
        }
      } catch (e) {}
    }
  }

  // If path was root ('/') or unrecognized, restore from localStorage if available
  if (!section || ((section === 'chat' || section === 'overview') && rawPath === '/')) {
    try {
      const savedSection = localStorage.getItem('looma_active_section');
      if (savedSection && SECTION_TO_PATH[savedSection]) {
        section = savedSection;
      }
    } catch (e) {}
  }

  if (!section) {
    section = 'chat';
  }

  const preset = params.get('preset') || 'last_30d';
  const rawSku = params.get('sku') || params.get('productId') || 'ALL';
  const sku = (rawSku === 'undefined' || rawSku === 'null' || !rawSku) ? 'ALL' : rawSku;
  const start = params.get('start') || params.get('startDate') || null;
  const end = params.get('end') || params.get('endDate') || null;
  const includeToday = params.get('includeToday') !== 'false';

  return { section, preset, start, end, sku, includeToday };
}

export function GlobalFilterProvider({ children }) {
  const initialUrlState = getInitialUrlState();

  // Navigation State from URL
  const [activeSection, setActiveSectionState] = useState(initialUrlState.section);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const toggleMobileMenu = () => setIsMobileMenuOpen(prev => !prev);
  const closeMobileMenu = () => setIsMobileMenuOpen(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    return localStorage.getItem('looma_sidebar_collapsed') === 'true' || localStorage.getItem('buddhaji_sidebar_collapsed') === 'true';
  });

  // Date Range State
  const initialPreset = initialUrlState.preset;
  const [includeToday, setIncludeTodayState] = useState(initialUrlState.includeToday !== false);
  const initialBounds = (initialPreset === 'custom' && initialUrlState.start && initialUrlState.end) 
    ? { start: initialUrlState.start, end: initialUrlState.end }
    : resolveClientDateRange(initialPreset, initialUrlState.includeToday !== false);

  const [datePreset, setDatePresetState] = useState(initialPreset);
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);

  // Global Scope Filters: Product Selection Only
  const [selectedSku, setSelectedSkuState] = useState(initialUrlState.sku);

  // Persist active section to localStorage
  useEffect(() => {
    if (activeSection) {
      try {
        localStorage.setItem('looma_active_section', activeSection);
      } catch (e) {}
    }
  }, [activeSection]);

  useEffect(() => {
    localStorage.setItem('looma_sidebar_collapsed', isSidebarCollapsed);
  }, [isSidebarCollapsed]);

  const toggleSidebar = () => {
    setIsSidebarCollapsed(prev => !prev);
  };

  // Helper to sync state to browser URL and history
  const updateUrl = useCallback((newSection, newPreset, newStart, newEnd, newSku, newIncludeToday, pushHistory = false) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.startsWith('/invite') || newSection === 'invite') return;
    const targetPath = SECTION_TO_PATH[newSection] || '/chat';
    const qs = new URLSearchParams(window.location.search);
    if (SECTION_TO_PATH[activeSection] !== targetPath) {
      qs.delete('tab');
    }
    if (newPreset && newPreset !== 'last_30d') qs.set('preset', newPreset);
    else qs.delete('preset');
    qs.set('includeToday', String(newIncludeToday));
    if (newPreset === 'custom' && newStart && newEnd) {
      qs.set('start', newStart);
      qs.set('end', newEnd);
    } else {
      qs.delete('start');
      qs.delete('end');
    }
    if (newSku && newSku !== 'ALL' && newSku !== 'undefined' && newSku !== 'null') {
      qs.set('sku', newSku);
    } else {
      qs.delete('sku');
    }
    const queryStr = qs.toString();
    const hashStr = window.location.hash || '';
    const newUrl = (queryStr ? `${targetPath}?${queryStr}` : targetPath) + hashStr;

    const currentFullUrl = window.location.pathname + window.location.search + hashStr;
    if (currentFullUrl !== newUrl) {
      if (pushHistory) {
        window.history.pushState({ section: newSection, preset: newPreset, sku: newSku, includeToday: newIncludeToday }, '', newUrl);
      } else {
        window.history.replaceState({ section: newSection, preset: newPreset, sku: newSku, includeToday: newIncludeToday }, '', newUrl);
      }
    }
  }, []);

  // Set active workspace and push to browser history
  const setActiveSection = (section) => {
    setActiveSectionState(section);
    if (section === 'marketing' || section === 'ads') {
      setChannelTabState('marketing');
      try { localStorage.setItem('looma_channel_tab', 'marketing'); } catch (e) {}
    } else if (section === 'shiprocket') {
      setChannelTabState('shiprocket');
      try { localStorage.setItem('looma_channel_tab', 'shiprocket'); } catch (e) {}
    } else if (section === 'shopify') {
      setChannelTabState('shopify');
      try { localStorage.setItem('looma_channel_tab', 'shopify'); } catch (e) {}
    }
    updateUrl(section, datePreset, startDate, endDate, selectedSku, includeToday, true);
  };

  const setDatePreset = (preset) => {
    setDatePresetState(preset);
    let start = startDate;
    let end = endDate;
    if (preset !== 'custom') {
      const bounds = resolveClientDateRange(preset, includeToday);
      start = bounds.start;
      end = bounds.end;
      setStartDate(start);
      setEndDate(end);
    }
    updateUrl(activeSection, preset, start, end, selectedSku, includeToday, false);
  };

  const setIncludeToday = (val) => {
    const isInc = Boolean(val);
    setIncludeTodayState(isInc);
    let start = startDate;
    let end = endDate;
    if (datePreset !== 'custom') {
      const bounds = resolveClientDateRange(datePreset, isInc);
      start = bounds.start;
      end = bounds.end;
      setStartDate(start);
      setEndDate(end);
    }
    updateUrl(activeSection, datePreset, start, end, selectedSku, isInc, false);
  };

  const setCustomDates = (start, end) => {
    setDatePresetState('custom');
    setStartDate(start);
    setEndDate(end);
    updateUrl(activeSection, 'custom', start, end, selectedSku, includeToday, false);
  };

  const setSelectedSku = (sku) => {
    const cleanSku = (sku === 'undefined' || sku === 'null' || !sku) ? 'ALL' : sku;
    setSelectedSkuState(cleanSku);
    updateUrl(activeSection, datePreset, startDate, endDate, cleanSku, includeToday, false);
  };

  const navigateToProduct360 = (sku) => {
    const cleanSku = (sku === 'undefined' || sku === 'null' || !sku) ? 'ALL' : sku;
    setSelectedSkuState(cleanSku);
    setActiveSectionState('product-360');
    updateUrl('product-360', datePreset, startDate, endDate, cleanSku, includeToday, true);
  };

  const navigateToAdCanvas = (sku, scope = 'product', adId = null) => {
    const cleanSku = (sku === 'undefined' || sku === 'null' || !sku) ? 'ALL' : sku;
    setSelectedSkuState(cleanSku);
    setActiveSectionState('ad-canvas');
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (cleanSku && cleanSku !== 'ALL') qs.set('sku', cleanSku);
      else qs.delete('sku');
      if (scope) qs.set('scope', scope);
      if (adId) qs.set('adId', adId);
      const queryStr = qs.toString();
      const newUrl = queryStr ? `/ad-canvas?${queryStr}` : '/ad-canvas';
      window.history.pushState({ section: 'ad-canvas', sku: cleanSku, scope, adId }, '', newUrl);
    }
  };

  // Browser Back/Forward navigation listener
  useEffect(() => {
    const handlePopState = () => {
      const urlState = getInitialUrlState();
      setActiveSectionState(urlState.section);
      setSelectedSkuState(urlState.sku);
      setIncludeTodayState(urlState.includeToday !== false);
      if (urlState.preset === 'custom' && urlState.start && urlState.end) {
        setDatePresetState('custom');
        setStartDate(urlState.start);
        setEndDate(urlState.end);
      } else {
        setDatePresetState(urlState.preset);
        const bounds = resolveClientDateRange(urlState.preset, urlState.includeToday !== false);
        setStartDate(bounds.start);
        setEndDate(bounds.end);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Initial URL normalization on mount (e.g. '/' -> '/overview')
  useEffect(() => {
    updateUrl(activeSection, datePreset, startDate, endDate, selectedSku, includeToday, false);
  }, [updateUrl]);

  // Active Channel Sub-Tab State (for contextual channel sync)
  const [channelTab, setChannelTabState] = useState(() => {
    if (initialUrlState.section === 'marketing' || initialUrlState.section === 'ads') return 'marketing';
    if (initialUrlState.section === 'shiprocket') return 'shiprocket';
    if (initialUrlState.section === 'shopify') return 'shopify';
    try {
      const saved = localStorage.getItem('looma_channel_tab');
      if (saved && ['marketing', 'shiprocket', 'shopify'].includes(saved)) return saved;
    } catch (e) {}
    return 'shopify';
  });

  const setChannelTab = (tab) => {
    setChannelTabState(tab);
    try { localStorage.setItem('looma_channel_tab', tab); } catch (e) {}
    if (['channels', 'shopify', 'shiprocket', 'marketing', 'ads'].includes(activeSection)) {
      setActiveSectionState(tab);
      updateUrl(tab, datePreset, startDate, endDate, selectedSku, includeToday, true);
    }
  };

  // Selected Channel Scope State (for granular API reads and AI chat scoping)
  const [selectedChannel, setSelectedChannelState] = useState('all');
  const setSelectedChannel = (channel) => {
    setSelectedChannelState(channel || 'all');
  };

  const filterParams = {
    preset: datePreset,
    startDate,
    endDate,
    includeToday,
    productId: selectedSku !== 'ALL' && selectedSku !== 'undefined' && selectedSku !== 'null' ? selectedSku : undefined,
    channel: selectedChannel !== 'all' && selectedChannel !== 'ALL' ? selectedChannel : undefined
  };

  return (
    <GlobalFilterContext.Provider value={{
      activeSection,
      setActiveSection,
      channelTab,
      setChannelTab,
      selectedChannel,
      setSelectedChannel,
      isSidebarCollapsed,
      toggleSidebar,
      isMobileMenuOpen,
      toggleMobileMenu,
      closeMobileMenu,
      datePreset,
      setDatePreset,
      startDate,
      endDate,
      includeToday,
      setIncludeToday,
      setCustomDates,
      selectedSku,
      setSelectedSku,
      navigateToProduct360,
      navigateToAdCanvas,
      filterParams
    }}>
      {children}
    </GlobalFilterContext.Provider>
  );
}

export function useGlobalFilters() {
  const context = useContext(GlobalFilterContext);
  if (!context) {
    throw new Error('useGlobalFilters must be used within a GlobalFilterProvider');
  }
  return context;
}

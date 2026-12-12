import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Box, 
  Search, 
  ChevronDown, 
  Check, 
  X, 
  Sparkles, 
  Layers, 
  TrendingUp, 
  ShoppingBag,
  Activity,
  Package
} from 'lucide-react';
import { useGlobalFilters } from '../context/GlobalFilterContext';
import { api } from '../utils/api';

/**
 * High-performance, searchable Product Selector combobox.
 * Formatted with LOOMA / Green Pixxel design system tokens.
 */
export default function ProductSelector({ className = '' }) {
  const { selectedSku, setSelectedSku, filterParams } = useGlobalFilters();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [products, setProducts] = useState([]);
  const [activityMap, setActivityMap] = useState(new Map());
  const [isLoading, setIsLoading] = useState(false);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  // Load products list on mount
  useEffect(() => {
    loadProducts();
  }, []);

  // Lazy load activity metrics ONLY when dropdown is opened to avoid unnecessary API reads
  useEffect(() => {
    if (isOpen && activityMap.size === 0) {
      loadProductActivity();
    }
  }, [isOpen]);

  const loadProducts = async () => {
    try {
      const prods = await api.getProducts();
      const productList = Array.isArray(prods) ? prods : (prods?.data || []);
      setProducts(productList);
    } catch (e) {
      console.warn('Failed to load catalog products:', e);
      setProducts([]);
    }
  };

  const loadProductActivity = async () => {
    try {
      const res = await api.getIntelligenceOverview(filterParams);
      if (res?.leaderboard) {
        const actMap = new Map();
        for (const item of res.leaderboard) {
          const sku = String(item.sku || '').toUpperCase();
          actMap.set(sku, {
            orders: Number(item.orders || 0),
            units: Number(item.placedUnits || item.orders || 0),
            adSpend: Number(item.adSpend || 0),
            deliveredRev: Number(item.deliveredRevenue || 0),
            netPat: Number(item.netPat || 0),
            status: item.status
          });
        }
        setActivityMap(actMap);
      }
    } catch (e) {
      // Keep existing map
    }
  };

  // Close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Focus search input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    } else {
      setSearchQuery('');
    }
  }, [isOpen]);

  // Group and sort products
  const { activeProducts, otherProducts, selectedProductObj } = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const safeProducts = Array.isArray(products) ? products : (products?.data || []);

    const filtered = safeProducts.filter(p => {
      if (!q) return true;
      const nameMatch = (p.name || '').toLowerCase().includes(q);
      const skuMatch = (p.sku || '').toLowerCase().includes(q);
      return nameMatch || skuMatch;
    });

    const active = [];
    const other = [];

    for (const p of filtered) {
      const sku = String(p.sku || '').toUpperCase();
      const act = activityMap.get(sku);
      const hasActivity = act && (act.orders > 0 || act.adSpend > 0 || act.deliveredRev > 0);

      if (hasActivity) {
        active.push({ ...p, activity: act });
      } else {
        other.push({ ...p, activity: act || { orders: 0, adSpend: 0, deliveredRev: 0 } });
      }
    }

    // Sort active products: Orders DESC -> Ad Spend DESC -> Title A-Z
    active.sort((a, b) => {
      if (b.activity.orders !== a.activity.orders) {
        return b.activity.orders - a.activity.orders;
      }
      if (b.activity.adSpend !== a.activity.adSpend) {
        return b.activity.adSpend - a.activity.adSpend;
      }
      return (a.name || '').localeCompare(b.name || '');
    });

    // Sort other products alphabetically
    other.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const selObj = products.find(p => String(p.sku || '').toUpperCase() === String(selectedSku || '').toUpperCase());

    return {
      activeProducts: active,
      otherProducts: other,
      selectedProductObj: selObj
    };
  }, [products, activityMap, searchQuery, selectedSku]);

  const handleSelect = (sku) => {
    setSelectedSku(sku);
    setIsOpen(false);
  };

  const formatShortCurrency = (num) => {
    if (!num || isNaN(num)) return '₹0';
    if (num >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
    if (num >= 1000) return `₹${(num / 1000).toFixed(1)}K`;
    return `₹${Math.round(num)}`;
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[var(--surface)] hover:bg-[var(--hover)] active:bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl text-xs font-semibold text-[var(--text-primary)] transition w-full max-w-sm sm:max-w-md min-w-[200px] cursor-pointer shadow-2xs focus:outline-none"
      >
        <div className="flex items-center gap-2 min-w-0 truncate text-left">
          {selectedSku === 'ALL' ? (
            <Box className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" />
          ) : (
            (() => {
              const selImg = selectedProductObj?.image_url || selectedProductObj?.featured_image_url || selectedProductObj?.imageUrl;
              return selImg ? (
                <div className="w-5 h-5 rounded-md overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs">
                  <img src={selImg} alt="" className="w-full h-full object-cover" onError={(e) => { e.target.style.display = 'none'; }} />
                </div>
              ) : (
                <Box className="h-3.5 w-3.5 text-[var(--brand-primary)] shrink-0" />
              );
            })()
          )}
          <div className="truncate">
            {selectedSku === 'ALL' ? (
              <span className="font-bold text-[var(--text-primary)]">
                {products.length > 0 ? `All Products (${products.length})` : 'All Products'}
              </span>
            ) : (
              <span className="font-bold text-[var(--text-primary)]">
                {selectedProductObj?.name || selectedSku}
                <span className="ml-1.5 px-1.5 py-0.2 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] font-mono text-[10px] border border-[var(--border)]">
                  {selectedSku}
                </span>
              </span>
            )}
          </div>
        </div>
        <ChevronDown className={`h-3.5 w-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Floating Searchable Popover Dropdown */}
      {isOpen && (
        <div 
          className="absolute left-0 mt-2 w-80 sm:w-96 max-w-[95vw] bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Search Header */}
          <div className="p-2.5 border-b border-[var(--border)] bg-[var(--surface-subtle)] flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search product title or SKU…"
              className="w-full bg-transparent text-xs font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Scrollable Results List */}
          <div ref={listRef} className="max-h-[340px] overflow-y-auto p-1.5 space-y-1 divide-y divide-[var(--border)] scrollbar-thin">
            
            {/* Top Option: All Catalog Products */}
            <div className="pb-1">
              <button
                type="button"
                onClick={() => handleSelect('ALL')}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                  selectedSku === 'ALL'
                    ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest font-bold shadow-2xs'
                    : 'text-[var(--text-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                    selectedSku === 'ALL' ? 'bg-white/20 text-current' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }`}>
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="font-bold block">All Catalog Products</span>
                    <span className={`text-[10px] font-mono ${selectedSku === 'ALL' ? 'opacity-80' : 'text-[var(--text-muted)]'}`}>
                      Portfolio overview across all {products.length || 0} catalog SKUs
                    </span>
                  </div>
                </div>
                {selectedSku === 'ALL' && <Check className="h-4 w-4 shrink-0 ml-2" />}
              </button>
            </div>

            {/* Group 1: Active in Selected Scope */}
            {activeProducts.length > 0 && (
              <div className="pt-1.5 space-y-1">
                <div className="px-3 py-1 flex items-center justify-between text-[10px] font-bold font-mono uppercase text-[var(--text-muted)] tracking-wider">
                  <span className="flex items-center gap-1">
                    <Activity className="h-3 w-3 text-emerald-600" />
                    Active in Selected Scope ({activeProducts.length})
                  </span>
                  <span>Orders · Spend</span>
                </div>

                {activeProducts.map((p, idx) => {
                  const isSelected = String(selectedSku).toUpperCase() === String(p.sku).toUpperCase();
                  const act = p.activity;
                  const pImg = p.image_url || p.featured_image_url || p.imageUrl;

                  return (
                    <button
                      key={p.id || p.shopify_variant_id || `${p.sku}_${idx}`}
                      type="button"
                      onClick={() => handleSelect(p.sku)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                        isSelected
                          ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest font-bold shadow-2xs'
                          : 'text-[var(--text-primary)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs mr-2.5">
                        {pImg ? (
                          <img src={pImg} alt="" className="w-full h-full object-cover" onError={(e) => { e.target.style.display = 'none'; }} />
                        ) : (
                          <Package className="w-4 h-4 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold truncate block">
                            {p.name}
                          </span>
                          <span className={`px-1.5 py-0.2 rounded font-mono text-[10px] shrink-0 border ${
                            isSelected ? 'bg-white/20 border-white/30 text-current' : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]'
                          }`}>
                            {p.sku}
                          </span>
                        </div>
                        <div className={`flex items-center gap-2 mt-0.5 text-[11px] font-mono ${
                          isSelected ? 'opacity-90' : 'text-[var(--text-muted)]'
                        }`}>
                          <span className="font-bold">
                            {act.orders} orders ({act.units} units)
                          </span>
                          <span>·</span>
                          <span>
                            {formatShortCurrency(act.adSpend)} ads
                          </span>
                          {act.deliveredRev > 0 && (
                            <>
                              <span>·</span>
                              <span>
                                {formatShortCurrency(act.deliveredRev)} del
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {isSelected && <Check className="h-4 w-4 shrink-0 ml-2" />}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Group 2: Other Catalog Products */}
            {otherProducts.length > 0 && (
              <div className="pt-1.5 space-y-1">
                <div className="px-3 py-1 text-[10px] font-bold font-mono uppercase text-[var(--text-muted)] tracking-wider">
                  <span>Other Catalog Products ({otherProducts.length})</span>
                </div>

                {otherProducts.map((p, idx) => {
                  const isSelected = String(selectedSku).toUpperCase() === String(p.sku).toUpperCase();
                  const pImg = p.image_url || p.featured_image_url || p.imageUrl;

                  return (
                    <button
                      key={p.id || p.shopify_variant_id || `${p.sku}_${idx}`}
                      type="button"
                      onClick={() => handleSelect(p.sku)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                        isSelected
                          ? 'bg-forest text-ecru dark:bg-ecru dark:text-forest font-bold shadow-2xs'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg overflow-hidden bg-[var(--surface-subtle)] border border-[var(--border)] shrink-0 flex items-center justify-center shadow-2xs mr-2.5">
                        {pImg ? (
                          <img src={pImg} alt="" className="w-full h-full object-cover" onError={(e) => { e.target.style.display = 'none'; }} />
                        ) : (
                          <Package className="w-4 h-4 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold truncate block">
                            {p.name}
                          </span>
                          <span className={`px-1.5 py-0.2 rounded font-mono text-[10px] shrink-0 border ${
                            isSelected ? 'bg-white/20 border-white/30 text-current' : 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border-[var(--border)]'
                          }`}>
                            {p.sku}
                          </span>
                        </div>
                        <span className={`text-[10px] font-mono block ${isSelected ? 'opacity-80' : 'text-[var(--text-muted)]'}`}>
                          No orders or ad spend in period
                        </span>
                      </div>

                      {isSelected && <Check className="h-4 w-4 shrink-0 ml-2" />}
                    </button>
                  );
                })}
              </div>
            )}

            {activeProducts.length === 0 && otherProducts.length === 0 && (
              <div className="py-6 text-center text-xs text-[var(--text-muted)] font-mono">
                {products.length === 0 ? 'No products in catalog yet. Ingest from Shopify.' : `No catalog products found matching "${searchQuery}".`}
              </div>
            )}

          </div>

          {/* Footer note */}
          <div className="px-3 py-2 bg-[var(--surface-subtle)] border-t border-[var(--border)] text-[10px] font-mono text-[var(--text-muted)] flex items-center justify-between">
            <span>{products.length} Synced Products</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  LayoutGrid,
  Minus,
  Plus,
  Search,
  SearchX,
  SlidersHorizontal,
  Sparkles,
  Store,
  Tag,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CategoryMeta,
  hasValidProductPrice,
  isCustomerVisibleProduct,
  Product,
  ProductCategory,
  StockMatrix,
} from '../data/products';
import { StoreId, StoreInfo } from '../data/stores';
import {
  findCompleteFulfilmentShops,
  StockQtyResolver,
  UnitConfigResolver,
} from '../utils/chithaMatcher';
import {
  computeLinePrice,
  formatBaseQty,
  formatPricePerUnit,
  getStockAvailabilityStatus,
} from '../utils/unitMath';
import { CartItem, Language } from '../types';
import { ProductImage } from './ProductImage';

interface ProductGridProps {
  lang: Language;
  activeStore: StoreInfo;
  cartStoreId: StoreId;
  allShopProducts: Product[];
  products: Product[];
  catalogMap: Record<string, Product>;
  selectedCategory: 'All' | ProductCategory;
  onSelectCategory: (cat: 'All' | ProductCategory) => void;
  selectedSubcategory: string;
  onSelectSubcategory: (sub: string) => void;
  selectedBrand: string;
  onSelectBrand: (brand: string) => void;
  priceSort: 'default' | 'price-asc' | 'price-desc';
  onPriceSortChange: (sort: 'default' | 'price-asc' | 'price-desc') => void;
  stockMatrix: StockMatrix;
  getStockQty: StockQtyResolver;
  getUnitConfig: UnitConfigResolver;
  getMinAlertQty: (product: Product, storeId: StoreId) => number;
  storeDistances: Record<StoreId, number>;
  cart: CartItem[];
  desiredUnavailableIds: string[];
  onToggleDesiredUnavailable: (productId: string) => void;
  onClearDesiredUnavailable: () => void;
  onAddToCart: (productId: string) => void;
  onUpdateCartQty: (productId: string, deltaBaseQty: number) => void;
  onSwitchEntireBasketToShop: (
    targetStoreId: StoreId,
    includeProductIds: string[]
  ) => void;
  onResetFilters: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

export const ProductGrid: React.FC<ProductGridProps> = ({
  lang,
  activeStore,
  cartStoreId,
  allShopProducts,
  products,
  catalogMap,
  selectedCategory,
  onSelectCategory,
  selectedSubcategory,
  onSelectSubcategory,
  selectedBrand,
  onSelectBrand,
  priceSort,
  onPriceSortChange,
  stockMatrix,
  getStockQty,
  getUnitConfig,
  getMinAlertQty: _getMinAlertQty,
  storeDistances,
  cart,
  desiredUnavailableIds,
  onToggleDesiredUnavailable,
  onClearDesiredUnavailable,
  onAddToCart,
  onUpdateCartQty,
  onSwitchEntireBasketToShop,
  onResetFilters,
  searchQuery,
  onSearchChange,
}) => {
  const isCartForThisStore = cartStoreId === activeStore.id;
  const productsSectionRef = useRef<HTMLDivElement>(null);

  const scrollToProductsSection = useCallback(() => {
    window.requestAnimationFrame(() => {
      const target = productsSectionRef.current;
      if (!target) return;
      const headerEl = document.querySelector('header');
      const headerHeight = headerEl
        ? headerEl.getBoundingClientRect().height
        : 72;
      const targetTop =
        target.getBoundingClientRect().top + window.scrollY - headerHeight - 14;
      window.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    });
  }, []);

  const handleCategoryClick = useCallback(
    (categoryId: 'All' | ProductCategory) => {
      onSelectCategory(categoryId);
      scrollToProductsSection();
    },
    [onSelectCategory, scrollToProductsSection]
  );

  const getQtyInCart = (productId: string) =>
    isCartForThisStore
      ? (cart.find((c) => c.productId === productId)?.quantity ?? 0)
      : 0;

  // Build active dynamic categories with real counts (supports both standard + dynamically added categories)
  const {
    categoryTabs,
    popularCategoryCards,
    availableSubcategories,
    availableBrands,
  } = useMemo(() => {
    const countMap = new Map<string, number>();
    const firstImageMap = new Map<string, string>();
    const subcatSet = new Set<string>();
    const brandSet = new Set<string>();

    const visibleShopProducts = allShopProducts.filter(
      isCustomerVisibleProduct
    );

    for (const p of visibleShopProducts) {
      const cat = (p.category || 'Sauces & Spreads').trim();
      countMap.set(cat, (countMap.get(cat) ?? 0) + 1);
      if (!firstImageMap.has(cat) && p.image) {
        firstImageMap.set(cat, p.image);
      }
      if (selectedCategory === 'All' || cat === selectedCategory) {
        if (p.subcategory && p.subcategory.trim()) {
          subcatSet.add(p.subcategory.trim());
        }
        if (p.brandName && p.brandName.trim()) {
          brandSet.add(p.brandName.trim());
        }
      }
    }

      const knownById = new Map<string, CategoryMeta>();
      for (const meta of CATEGORIES) {
        if (meta.id !== 'All') {
          knownById.set(meta.id, meta);
        }
      }

      const activeCategories: Array<
        CategoryMeta & { count: number; resolvedImage?: string }
      > = [];

      // Keep defined categories that have >= 1 product in exact catalog order
      for (const meta of CATEGORIES) {
        if (
          meta.id === 'All' ||
          meta.id === 'Needs Classification' ||
          meta.id === 'Needs Review'
        ) {
          continue;
        }
        const count = countMap.get(meta.id) ?? 0;
        if (count > 0) {
          activeCategories.push({
            ...meta,
            count,
            resolvedImage: meta.image || firstImageMap.get(meta.id),
          });
        }
      }

      // Append any dynamically created/extracted categories not in CATEGORIES
      for (const [catName, count] of countMap.entries()) {
        if (
          catName !== 'Needs Classification' &&
          catName !== 'Needs Review' &&
          !knownById.has(catName) &&
          count > 0
        ) {
          activeCategories.push({
            id: catName as ProductCategory,
            labelEn: catName,
            labelKn: catName,
            count,
            resolvedImage: firstImageMap.get(catName),
          });
        }
      }

      const tabs: Array<{
        id: 'All' | ProductCategory;
        labelEn: string;
        labelKn: string;
        count: number;
      }> = [
        {
          id: 'All',
          labelEn: 'All',
          labelKn: 'ಎಲ್ಲಾ',
          count: visibleShopProducts.length,
        },
        ...activeCategories,
      ];

      // Popular Category Cards: showcase categories with curated category cards first, then remaining active ones
      const popular = [...activeCategories]
        .filter(
          (c) => c.id !== 'Needs Review' && c.id !== 'Needs Classification'
        )
        .sort((a, b) => {
          const aHasCatImg = a.image?.startsWith('/assets/categories/') ? 1 : 0;
          const bHasCatImg = b.image?.startsWith('/assets/categories/') ? 1 : 0;
          if (aHasCatImg !== bHasCatImg) return bHasCatImg - aHasCatImg;
          return b.count - a.count;
        });

      return {
        categoryTabs: tabs,
        popularCategoryCards: popular,
        availableSubcategories: Array.from(subcatSet).sort((a, b) =>
          a.localeCompare(b)
        ),
        availableBrands: Array.from(brandSet).sort((a, b) =>
          a.localeCompare(b)
        ),
      };
    }, [allShopProducts, selectedCategory]);

  // Evaluate strict single-shop whole-basket recommendation whenever the user marks an unavailable item
  // OR when an existing cart item at this store is currently out of stock
  const cartOutOfStockIds = isCartForThisStore
    ? cart
        .filter((c) => !stockMatrix[c.productId]?.[activeStore.id])
        .map((c) => c.productId)
    : [];

  const activeUnavailableNeeds = Array.from(
    new Set([
      ...cartOutOfStockIds,
      ...desiredUnavailableIds.filter(
        (pid) => !stockMatrix[pid]?.[activeStore.id]
      ),
    ])
  );

  const wholeBasketRequiredIds = Array.from(
    new Set([
      ...(isCartForThisStore ? cart.map((c) => c.productId) : []),
      ...activeUnavailableNeeds,
    ])
  );

  const completeAltShops =
    activeUnavailableNeeds.length > 0
      ? findCompleteFulfilmentShops(
          wholeBasketRequiredIds,
          activeStore.id,
          stockMatrix,
          storeDistances,
          undefined,
          getStockQty
        )
      : [];

  const recommendedShop = completeAltShops[0] ?? null;

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== 'All' ||
    selectedSubcategory !== 'All' ||
    selectedBrand !== 'All' ||
    priceSort !== 'default';

  return (
    <section
      aria-label="Shop Portal Shelves & Products"
      className="mx-auto max-w-7xl px-4 pb-32 sm:px-6 lg:px-8"
    >
      {/* Strict Single-Shop Whole-Basket Recommendation Banner (Never Splits Orders) */}
      {activeUnavailableNeeds.length > 0 && (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#CFDDF6] bg-[#EEF3FC] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#375CA8] shadow-xs">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              {recommendedShop ? (
                <>
                  <p className="text-sm font-semibold text-[#1E3566]">
                    {lang === 'kn'
                      ? `${recommendedShop.nameKn} (${storeDistances[recommendedShop.id]} km) ನಿಮ್ಮ ಸಂಪೂರ್ಣ ಬುಟ್ಟಿಯನ್ನು ಪೂರೈಸಬಲ್ಲದು`
                      : `${recommendedShop.nameEn} (${storeDistances[recommendedShop.id]} km) can fulfil your entire basket`}
                  </p>
                  <p className="mt-0.5 text-xs text-[#445C8F]">
                    {lang === 'kn'
                      ? `${activeStore.nameKn} ನಲ್ಲಿಲ್ಲದ ವಸ್ತುಗಳು ಸೇರಿದಂತೆ ಎಲ್ಲಾ ${wholeBasketRequiredIds.length} ವಸ್ತುಗಳು ಒಂದೇ ಅಂಗಡಿಯಲ್ಲಿ ಲಭ್ಯವಿವೆ.`
                      : `All ${wholeBasketRequiredIds.length} item${
                          wholeBasketRequiredIds.length > 1 ? 's' : ''
                        } (including ${activeUnavailableNeeds
                          .map((id) => catalogMap[id]?.nameEn)
                          .filter(Boolean)
                          .join(', ')}) are in stock there — no order splitting needed.`}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-[#1E3566]">
                    {lang === 'kn'
                      ? 'ಒಂದೇ ಹತ್ತಿರದ ಅಂಗಡಿಯಲ್ಲಿ ಎಲ್ಲಾ ವಸ್ತುಗಳು ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ'
                      : 'No single nearby shop can fulfil all selected items right now'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#445C8F]">
                    {lang === 'kn'
                      ? 'ಕಿರಾಣಾ ಸೇತು ಆರ್ಡರ್‌ಗಳನ್ನು ಬೇರೆ ಅಂಗಡಿಗಳಿಗೆ ವಿಭಜಿಸುವುದಿಲ್ಲ. ಲಭ್ಯವಿರುವ ವಸ್ತುಗಳೊಂದಿಗೆ ಮುಂದುವರಿಯಿರಿ.'
                      : 'KiranaSetu keeps every order with one trusted shop and never splits baskets across stores.'}
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {recommendedShop && (
              <button
                type="button"
                onClick={() =>
                  onSwitchEntireBasketToShop(
                    recommendedShop.id,
                    activeUnavailableNeeds
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 whitespace-nowrap"
                style={{ backgroundColor: recommendedShop.accentHex }}
              >
                <Store className="h-3.5 w-3.5" />
                <span>
                  {lang === 'kn'
                    ? `${recommendedShop.nameKn} ಗೆ ಬದಲಿಸಿ`
                    : `Switch Entire Basket to ${recommendedShop.nameEn}`}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClearDesiredUnavailable}
              aria-label="Dismiss recommendation"
              className="rounded-full p-1.5 text-[#445C8F] hover:bg-white/70"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Shop Portal Top Search, Subcategory & Price Sort Bar */}
      <div className="mb-4 rounded-2xl border border-[#ECE7DC] bg-white p-3.5 shadow-[0_2px_10px_-6px_rgba(31,36,31,0.08)]">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                lang === 'kn'
                  ? 'ಉತ್ಪನ್ನ, ಬ್ರ್ಯಾಂಡ್ ಅಥವಾ ವಿಭಾಗ ಹುಡುಕಿ (ಉದಾ: Tata Tea, Cadbury, Haldiram\'s, Dove, Harpic, Surf Excel, ಅಕ್ಕಿ)...'
                  : "Search products, brands, or categories (e.g. Tata Tea, Cadbury, Haldiram's, Dove, Harpic, Surf Excel, Toor Dal)..."
              }
              aria-label="Search products in shop portal"
              className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-2.5 pl-10 pr-9 text-xs text-[#1F241F] placeholder:text-[#8E938B] focus:border-[#236B48] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#7A7E77] hover:bg-[#EFEAE0] hover:text-[#1F241F]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {availableBrands.length > 0 && (
              <div className="relative">
                <Award className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6C716A]" />
                <select
                  value={selectedBrand}
                  onChange={(e) => onSelectBrand(e.target.value)}
                  aria-label="Filter by brand"
                  className="max-w-[165px] rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-2 pl-8 pr-3 text-xs font-medium text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                >
                  <option value="All">
                    {lang === 'kn' ? 'ಎಲ್ಲಾ ಬ್ರ್ಯಾಂಡ್‌ಗಳು' : 'All Brands'}
                  </option>
                  {availableBrands.map((brand) => (
                    <option key={brand} value={brand}>
                      {brand}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {availableSubcategories.length > 0 && (
              <div className="relative">
                <Tag className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6C716A]" />
                <select
                  value={selectedSubcategory}
                  onChange={(e) => onSelectSubcategory(e.target.value)}
                  aria-label="Filter by subcategory"
                  className="max-w-[175px] rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-2 pl-8 pr-3 text-xs font-medium text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                >
                  <option value="All">
                    {lang === 'kn' ? 'ಎಲ್ಲಾ ಉಪ-ವಿಭಾಗಗಳು' : 'All Subcategories'}
                  </option>
                  {availableSubcategories.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <SlidersHorizontal className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6C716A]" />
              <select
                value={priceSort}
                onChange={(e) =>
                  onPriceSortChange(
                    e.target.value as 'default' | 'price-asc' | 'price-desc'
                  )
                }
                aria-label="Sort products by price"
                className="rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-2 pl-8 pr-3 text-xs font-medium text-[#1F241F] focus:border-[#236B48] focus:outline-none"
              >
                <option value="default">
                  {lang === 'kn' ? 'ವಿಂಗಡಣೆ: ಡೀಫಾಲ್ಟ್' : 'Sort: Default'}
                </option>
                <option value="price-asc">
                  {lang === 'kn' ? 'ಬೆಲೆ: ಕಡಿಮೆಯಿಂದ ಹೆಚ್ಚು' : 'Price: Low to High'}
                </option>
                <option value="price-desc">
                  {lang === 'kn' ? 'ಬೆಲೆ: ಹೆಚ್ಚಿನಿಂದ ಕಡಿಮೆ' : 'Price: High to Low'}
                </option>
              </select>
            </div>
          </div>
        </div>

        {/* Category Filter Buttons */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 soft-scroll">
          {categoryTabs.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryClick(cat.id)}
                className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer"
                style={
                  active
                    ? {
                        backgroundColor: activeStore.accentHex,
                        borderColor: activeStore.accentHex,
                        color: '#FFFFFF',
                      }
                    : {
                        backgroundColor: '#FAF8F3',
                        borderColor: '#E8E2D5',
                        color: '#464B45',
                      }
                }
              >
                <span>{lang === 'kn' ? cat.labelKn : cat.labelEn}</span>
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-white/85' : 'text-[#7A7E77]'
                  }`}
                >
                  ({cat.count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* POPULAR CATEGORIES SECTION */}
      {popularCategoryCards.length > 0 && (
        <div className="mb-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-[#236B48]" />
              <h2 className="font-display text-base font-semibold tracking-tight text-[#1F241F] sm:text-lg">
                {lang === 'kn' ? 'ಜನಪ್ರಿಯ ವಿಭಾಗಗಳು' : 'Popular Categories'}
              </h2>
            </div>
            {selectedCategory !== 'All' && (
              <button
                type="button"
                onClick={() => handleCategoryClick('All')}
                className="text-xs font-semibold text-[#236B48] hover:underline cursor-pointer"
              >
                {lang === 'kn' ? 'ಎಲ್ಲಾ ವಿಭಾಗಗಳು ನೋಡಿ' : 'Show all categories'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {popularCategoryCards.map((cat) => {
              const isSelected = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategoryClick(cat.id)}
                  className={`group flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                    isSelected
                      ? 'shadow-[0_10px_24px_-14px_rgba(31,36,31,0.22)]'
                      : 'border-[#ECE7DC] hover:border-[#D9D1C1]'
                  }`}
                  style={
                    isSelected
                      ? {
                          borderColor: activeStore.accentHex,
                          boxShadow: `0 0 0 1px ${activeStore.accentHex}`,
                        }
                      : undefined
                  }
                >
                  <div className="category-image-container">
                    {cat.resolvedImage ? (
                      <ProductImage
                        src={cat.resolvedImage}
                        alt={cat.labelEn}
                        className="rounded-xl transition-transform duration-300 group-hover:scale-[1.04]"
                        fallbackIconClassName="h-8 w-8 text-[#8D9289]"
                      />
                    ) : (
                      <LayoutGrid className="h-8 w-8 text-[#8D9289]" />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between border-t border-[#F4EFE6] bg-[#FCFBF7] px-3 py-2.5">
                    <p className="text-xs font-semibold leading-snug text-[#1F241F] line-clamp-2">
                      {lang === 'kn' ? cat.labelKn : cat.labelEn}
                    </p>
                    <p
                      className="mt-1 text-[11px] font-medium tabular-nums"
                      style={{
                        color: isSelected ? activeStore.accentHex : '#6C716A',
                      }}
                    >
                      {lang === 'kn'
                        ? `${cat.count} ಉತ್ಪನ್ನಗಳು`
                        : `${cat.count} product${cat.count === 1 ? '' : 's'}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ALL GROCERY PRODUCTS / SELECTED CATEGORY SECTION (Auto-Scroll Target) */}
      <div
        id="category-products-section"
        ref={productsSectionRef}
        className="mb-4 flex scroll-mt-24 flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] pb-3"
      >
        <div>
          <h2 className="font-display text-lg font-semibold text-[#1F241F] sm:text-xl">
            {selectedCategory === 'All'
              ? lang === 'kn'
                ? 'ಎಲ್ಲಾ ಉತ್ಪನ್ನಗಳು'
                : 'All Products'
              : lang === 'kn'
                ? categoryTabs.find((c) => c.id === selectedCategory)?.labelKn ??
                  selectedCategory
                : selectedCategory}
          </h2>
          <p className="text-xs text-[#6C716A] tabular-nums">
            {lang === 'kn'
              ? `${activeStore.nameKn} • ${products.length} ವಸ್ತುಗಳು${selectedBrand !== 'All' ? ` • ${selectedBrand}` : ''}`
              : `${activeStore.nameEn} • ${products.length} product${
                  products.length === 1 ? '' : 's'
                }${selectedBrand !== 'All' ? ` by ${selectedBrand}` : ''}${
                  selectedSubcategory !== 'All' ? ` in ${selectedSubcategory}` : ''
                }`}
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1 rounded-full border border-[#E5DFD3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1F241F] hover:bg-[#F8F5EE] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>{lang === 'kn' ? 'ಎಲ್ಲಾ ಉತ್ಪನ್ನಗಳನ್ನು ನೋಡಿ' : 'View All Products'}</span>
          </button>
        )}
      </div>

      {/* Empty Search Result */}
      {products.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#ECE7DC] bg-white px-6 py-16 text-center">
          <SearchX className="h-9 w-9 text-[#9EA29A]" />
          <h3 className="font-display mt-3 text-lg font-semibold text-[#1F241F]">
            {lang === 'kn'
              ? `"${searchQuery}" ಗೆ ಹೊಂದಾಣಿಕೆಯಾಗುವ ವಸ್ತುಗಳು ಸಿಗಲಿಲ್ಲ`
              : `No matching products found${searchQuery ? ` for "${searchQuery}"` : ''}`}
          </h3>
          <p className="mt-1 text-sm text-[#646962]">
            {lang === 'kn'
              ? `${activeStore.nameKn} ನಲ್ಲಿ ಈ ವಸ್ತು ಲಭ್ಯವಿಲ್ಲ. ಬೇರೆ ಪದ ಹುಡುಕಿ ಅಥವಾ ಎಲ್ಲಾ ವಿಭಾಗಗಳನ್ನು ನೋಡಿ.`
              : `No exact matches are available at ${activeStore.nameEn}. Try searching in English, Kannada, or Hindi (e.g. Rice, Cadbury, Oreo, Toor Dal, ಅಕ್ಕಿ, दाल).`}
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 rounded-full border border-[#E5DFD3] bg-[#F8F5EE] px-4 py-2 text-xs font-semibold text-[#1F241F] hover:bg-[#EFEAE0] cursor-pointer"
          >
            {lang === 'kn' ? 'ಎಲ್ಲಾ ವಸ್ತುಗಳನ್ನು ತೋರಿಸಿ' : 'Show all groceries'}
          </button>
        </div>
      ) : (
        /* 4-Column Crisp White Product Grid */
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {products.map((product) => {
            const unitConfig = getUnitConfig(product);
            const availQty = getStockQty(product.id, activeStore.id);
            const hasValidPrice = hasValidProductPrice(product);
            const stockStatus = !hasValidPrice
              ? 'out-of-stock'
              : getStockAvailabilityStatus(availQty, unitConfig);
            const isStockAvailable =
              Boolean(stockMatrix[product.id]?.[activeStore.id]) &&
              stockStatus !== 'out-of-stock';
            const isOrderable = hasValidPrice && isStockAvailable;
            const effectiveStatus = isOrderable ? stockStatus : 'out-of-stock';
            const qtyHere = getQtyInCart(product.id);
            const atStockLimit =
              qtyHere + unitConfig.stepBaseQty > availQty;
            const isMarkedDesired = desiredUnavailableIds.includes(product.id);
            const availLabel = formatBaseQty(availQty, unitConfig, lang);
            const selectedPrice =
              qtyHere > 0 && hasValidPrice
                ? computeLinePrice(qtyHere, product.price, unitConfig)
                : null;

            const secondaryMeta = [
              product.variant?.trim() || '',
              product.packageSize?.trim() || '',
              product.subcategory?.trim() || '',
            ].filter(Boolean);

            return (
              <article
                key={product.id}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white p-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-16px_rgba(31,36,31,0.18)]"
              >
                {/* Dedicated Status Row Above Image — Never Overlaps Packaging */}
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#7A7E77]">
                    {product.brandName?.trim() || product.category}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide tabular-nums ${
                      effectiveStatus === 'in-stock'
                        ? 'border border-[#DCECE2] bg-[#EAF5EE] text-[#236B48]'
                        : effectiveStatus === 'only-few-left'
                          ? 'border border-[#F3DFB4] bg-[#FEF7E6] text-[#9A6112]'
                          : 'border border-[#F2D4C8] bg-[#FDF0EB] text-[#B84A27]'
                    }`}
                  >
                    {effectiveStatus === 'in-stock'
                      ? lang === 'kn'
                        ? 'ಲಭ್ಯವಿದೆ'
                        : 'In Stock'
                      : effectiveStatus === 'only-few-left'
                        ? lang === 'kn'
                          ? 'ಕಡಿಮೆ ಸ್ಟಾಕ್'
                          : 'Only Few Left'
                        : lang === 'kn'
                          ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ'
                          : 'Out of Stock'}
                  </span>
                </div>

                {/* Fixed-Height Pure White Single-Product Image Container */}
                <div className="product-image-container rounded-xl border border-[#F3EEE5]">
                  <ProductImage
                    src={product.image}
                    alt={`${product.nameEn} (${product.nameKn})`}
                    showPlaceholderLabel
                    fallbackIconClassName="h-9 w-9 text-[#9EA29A]"
                    className={`transition-transform duration-300 group-hover:scale-[1.03] ${
                      !isOrderable ? 'opacity-70 grayscale-[15%]' : ''
                    }`}
                  />
                </div>

                {/* Product Metadata & Actions */}
                <div className="mt-3 flex flex-1 flex-col justify-between px-0.5">
                  <div>
                    <h3 className="text-[15px] font-semibold leading-snug text-[#1F241F]">
                      {lang === 'kn' ? product.nameKn : product.nameEn}
                    </h3>
                    <p className="font-kannada mt-0.5 text-[12.5px] text-[#666B64]">
                      {lang === 'kn' ? product.nameEn : product.nameKn}
                    </p>
                    {secondaryMeta.length > 0 && (
                      <p className="mt-1 text-[11.5px] font-medium text-[#585D57] truncate">
                        {secondaryMeta.join(' · ')}
                      </p>
                    )}
                    <p className="mt-1 text-xs font-medium text-[#848981]">
                      {!hasValidPrice ? (
                        <span className="font-semibold text-[#B84A27]">
                          {lang === 'kn' ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ' : 'Out of Stock'}
                        </span>
                      ) : (
                        <>
                          {formatPricePerUnit(product.price, unitConfig, lang)}
                          {isStockAvailable && (
                            <span
                              className={`ml-1.5 text-[11px] tabular-nums ${
                                effectiveStatus === 'only-few-left'
                                  ? 'font-semibold text-[#9A6112]'
                                  : 'text-[#7A7E77]'
                              }`}
                            >
                              {effectiveStatus === 'only-few-left'
                                ? lang === 'kn'
                                  ? `• ಕೇವಲ ${availLabel} ಬಾಕಿ`
                                  : `• Only ${availLabel} left`
                                : lang === 'kn'
                                  ? `• ${availLabel} ಲಭ್ಯವಿದೆ`
                                  : `• ${availLabel} in stock`}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                  </div>

                  {/* Price & Action Row */}
                  <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[#F2EDE3] pt-3">
                    {!hasValidPrice ? (
                      <div className="leading-tight">
                        <span className="text-xs font-bold uppercase tracking-wide text-[#B84A27]">
                          {lang === 'kn' ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ' : 'OUT OF STOCK'}
                        </span>
                        {(product.packageSize || product.unitEn) && (
                          <span className="block text-[10px] font-medium text-[#848981]">
                            {product.packageSize || product.unitEn}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="leading-tight">
                        <span className="text-base font-bold text-[#1F241F] tabular-nums">
                          ₹{selectedPrice !== null ? selectedPrice : product.price}
                        </span>
                        <span className="block text-[10px] font-medium text-[#7A7E77] tabular-nums">
                          {qtyHere > 0
                            ? formatBaseQty(qtyHere, unitConfig, lang)
                            : `per ${formatBaseQty(unitConfig.priceUnitBaseQty, unitConfig, lang)}`}
                        </span>
                      </div>
                    )}

                    {!hasValidPrice ? (
                      <button
                        type="button"
                        disabled
                        className="inline-flex h-8 items-center rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-2.5 text-[11px] font-bold uppercase tracking-wide text-[#B84A27] cursor-not-allowed whitespace-nowrap"
                      >
                        {lang === 'kn' ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ' : 'OUT OF STOCK'}
                      </button>
                    ) : isStockAvailable ? (
                      qtyHere > 0 ? (
                        <div
                          className="inline-flex items-center rounded-xl border p-0.5"
                          style={{
                            borderColor: activeStore.borderHex,
                            backgroundColor: activeStore.washHex,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateCartQty(product.id, -unitConfig.stepBaseQty)
                            }
                            aria-label={`Decrease quantity of ${product.nameEn}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[#1F241F] shadow-2xs transition-colors hover:bg-[#F8F5EE]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span
                            className="min-w-[44px] px-1 text-center text-[11px] font-bold tabular-nums whitespace-nowrap"
                            style={{ color: activeStore.accentHex }}
                          >
                            {formatBaseQty(qtyHere, unitConfig, lang)}
                          </span>
                          <button
                            type="button"
                            disabled={atStockLimit}
                            onClick={() =>
                              onUpdateCartQty(product.id, unitConfig.stepBaseQty)
                            }
                            aria-label={`Increase quantity of ${product.nameEn}`}
                            title={
                              atStockLimit
                                ? `Max available stock (${availLabel}) reached`
                                : undefined
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-white shadow-2xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                            style={{ backgroundColor: activeStore.accentHex }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(product.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition-all hover:opacity-95 whitespace-nowrap cursor-pointer"
                          style={{
                            borderColor: activeStore.borderHex,
                            backgroundColor: activeStore.washHex,
                            color: activeStore.accentHex,
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>
                            {lang === 'kn'
                              ? 'ಸೇರಿಸಿ'
                              : `Add ${formatBaseQty(unitConfig.minOrderBaseQty, unitConfig, lang)}`}
                          </span>
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => onToggleDesiredUnavailable(product.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        style={
                          isMarkedDesired
                            ? {
                                backgroundColor: '#EEF3FC',
                                borderColor: '#CFDDF6',
                                color: '#375CA8',
                              }
                            : {
                                backgroundColor: '#FDF0EB',
                                borderColor: '#F2D4C8',
                                color: '#B84A27',
                              }
                        }
                      >
                        <Store className="h-3 w-3 shrink-0" />
                        <span>
                          {isMarkedDesired
                            ? lang === 'kn'
                              ? 'ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ'
                              : 'Checking Shops'
                            : lang === 'kn'
                              ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ'
                              : 'OUT OF STOCK'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  PackageCheck,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Tag,
  Truck,
} from 'lucide-react';
import {
  sortStoresByOption,
  STORES,
  StoreId,
  StoreSortOption,
} from '../data/stores';
import { Language, ShopOwnershipDoc, ShopServiceability } from '../types';
import { evaluateLiveShopStatus } from '../utils/shopHours';

interface StorefrontGridProps {
  lang: Language;
  activeStoreId: StoreId;
  cartStoreId: StoreId;
  totalBasketCount: number;
  storeDistances: Record<StoreId, number>;
  storeDeliveryRadii: Record<StoreId, number>;
  storeServiceability: Record<StoreId, ShopServiceability>;
  shopOwnerships?: Partial<Record<StoreId, ShopOwnershipDoc>>;
  hasConfirmedLocation: boolean;
  onSelectStore: (id: StoreId) => void;
  onOpenLocationPicker?: () => void;
}

export const StorefrontGrid: React.FC<StorefrontGridProps> = ({
  lang,
  activeStoreId,
  cartStoreId,
  totalBasketCount,
  storeDistances,
  storeDeliveryRadii,
  storeServiceability,
  shopOwnerships,
  hasConfirmedLocation,
  onSelectStore,
  onOpenLocationPicker,
}) => {
  const [sortBy, setSortBy] = useState<StoreSortOption>('distance');
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => setLiveNow(new Date());
    const timer = setInterval(tick, 15000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const orderedStores = React.useMemo(
    () =>
      sortStoresByOption(
        STORES,
        sortBy,
        storeDistances,
        storeDeliveryRadii,
        hasConfirmedLocation
      ),
    [sortBy, hasConfirmedLocation, storeDistances, storeDeliveryRadii]
  );

  const nearestStoreId = React.useMemo(() => {
    if (!hasConfirmedLocation) return null;
    let bestId: StoreId | null = null;
    let bestDist = Infinity;
    for (const s of STORES) {
      const d = storeDistances[s.id] ?? s.distanceKm;
      if (d < bestDist) {
        bestDist = d;
        bestId = s.id;
      }
    }
    return bestId;
  }, [hasConfirmedLocation, storeDistances]);

  const eligibleShopCount = React.useMemo(() => {
    if (!hasConfirmedLocation) return 0;
    return STORES.filter((s) => storeServiceability[s.id]?.isDeliveryAvailable)
      .length;
  }, [hasConfirmedLocation, storeServiceability]);

  return (
    <section
      id="storefronts"
      aria-label="Neighborhood Kirana Storefronts"
      className="mx-auto max-w-7xl px-4 pt-7 pb-6 sm:px-6 lg:px-8"
    >
      {/* Editorial Section Header + Storefront Sort Dropdown */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7A7365]">
            {lang === 'kn'
              ? 'ಶಿವಮೊಗ್ಗದ ನಂಬಿಕಸ್ತ ಕಿರಾಣಾ ಅಂಗಡಿಗಳು'
              : 'Shivamogga Neighborhood Courtyard'}
          </p>
          <h1 className="font-display mt-0.5 text-2xl font-semibold tracking-tight text-[#1F241F] sm:text-[28px]">
            {lang === 'kn'
              ? 'ನಿಮ್ಮ ಹತ್ತಿರದ ಕಿರಾಣಾ ಅಂಗಡಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ'
              : 'Step into your neighborhood Kirana'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
          <p className="text-xs text-[#5F645E] sm:text-right">
            {sortBy === 'min-basket'
              ? lang === 'kn'
                ? 'ಕನಿಷ್ಠ ಬುಟ್ಟಿ ಆರ್ಡರ್ ಪ್ರಕಾರ ವಿಂಗಡಿಸಲಾಗಿದೆ'
                : 'Sorted by lowest minimum basket order'
              : sortBy === 'delivery-availability'
                ? hasConfirmedLocation && eligibleShopCount > 0
                  ? lang === 'kn'
                    ? `ನಿಮ್ಮ ಸ್ಥಳಕ್ಕೆ ವಿತರಣೆ ಲಭ್ಯವಿರುವ ${eligibleShopCount} ಅಂಗಡಿಗಳನ್ನು ಮೊದಲು ತೋರಿಸಲಾಗಿದೆ`
                    : `Showing ${eligibleShopCount} delivery-eligible nearby shop${eligibleShopCount > 1 ? 's' : ''} first`
                  : lang === 'kn'
                    ? 'ವಿತರಣಾ ಲಭ್ಯತೆ ಮತ್ತು ವ್ಯಾಪ್ತಿಯ ಪ್ರಕಾರ ವಿಂಗಡಿಸಲಾಗಿದೆ'
                    : 'Sorted by delivery availability & coverage'
                : hasConfirmedLocation
                  ? lang === 'kn'
                    ? 'ನಿಮ್ಮ ಸ್ಥಳದಿಂದ ಅತಿ ಹತ್ತಿರದ ಅಂಗಡಿಗಳನ್ನು ಮೊದಲು ತೋರಿಸಲಾಗಿದೆ'
                    : 'Sorted by nearest distance from your location'
                  : lang === 'kn'
                    ? 'ಉತ್ಪನ್ನಗಳನ್ನು ನೋಡಲು ಅಂಗಡಿ ಆಯ್ಕೆಮಾಡಿ'
                    : 'Select a shop to browse products directly'}
          </p>

          {/* Storefront Sort Dropdown */}
          <div className="relative shrink-0">
            <SlidersHorizontal className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5F645E]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StoreSortOption)}
              aria-label={
                lang === 'kn'
                  ? 'ಕಿರಾಣಾ ಅಂಗಡಿಗಳನ್ನು ವಿಂಗಡಿಸಿ'
                  : 'Sort Kirana stores'
              }
              className="rounded-xl border border-[#E5DFD3] bg-white py-2 pl-8 pr-3 text-xs font-semibold text-[#1F241F] shadow-2xs transition-colors hover:border-[#CFC7B7] focus:border-[#236B48] focus:outline-none cursor-pointer"
            >
              <option value="distance">
                {lang === 'kn'
                  ? 'ವಿಂಗಡಿಸಿ: ದೂರ (ಹತ್ತಿರದವು ಮೊದಲು)'
                  : 'Sort: Distance (Nearest)'}
              </option>
              <option value="delivery-availability">
                {lang === 'kn'
                  ? 'ವಿಂಗಡಿಸಿ: ವಿತರಣೆ ಲಭ್ಯತೆ'
                  : 'Sort: Delivery Availability'}
              </option>
              <option value="min-basket">
                {lang === 'kn'
                  ? 'ವಿಂಗಡಿಸಿ: ಕನಿಷ್ಠ ಬುಟ್ಟಿ ಆರ್ಡರ್'
                  : 'Sort: Minimum Basket Order'}
              </option>
            </select>
          </div>

          {!hasConfirmedLocation && onOpenLocationPicker && (
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="inline-flex items-center gap-1 rounded-full border border-[#CEE6D7] bg-[#EAF5EE] px-3 py-1.5 text-xs font-semibold text-[#236B48] transition-colors hover:bg-[#DCF0E3] cursor-pointer whitespace-nowrap"
            >
              <MapPin className="h-3 w-3" />
              <span>
                {lang === 'kn' ? 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ' : 'Select Location'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Equal-Height Pastel Postcard Storefronts (Exact Preserved Design) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {orderedStores.map((store) => {
          const isActive = store.id === activeStoreId;
          const itemsInThisStore =
            store.id === cartStoreId ? totalBasketCount : 0;
          const dist = storeDistances[store.id];
          const serviceability = storeServiceability[store.id];
          const maxRadiusKm =
            serviceability?.maxDeliveryRadiusKm ??
            storeDeliveryRadii[store.id] ??
            store.defaultDeliveryRadiusKm;
          const isDeliveryAvailable = serviceability?.isDeliveryAvailable;
          const isNearest =
            hasConfirmedLocation && nearestStoreId === store.id;
          const liveStatus = evaluateLiveShopStatus(
            store,
            shopOwnerships?.[store.id],
            liveNow
          );

          return (
            <article
              key={store.id}
              onClick={() => onSelectStore(store.id)}
              className="group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl bg-white transition-all duration-200 hover:-translate-y-0.5"
              style={{
                border: isActive
                  ? `1.5px solid ${store.accentHex}`
                  : '1px solid #ECE7DC',
                boxShadow: isActive
                  ? `0 10px 26px -14px ${store.accentHex}55`
                  : '0 2px 10px -6px rgba(31,36,31,0.08)',
              }}
            >
              {/* Pastel Awning Header with Subtle Scalloped Accent */}
              <div
                className="relative px-4 pt-4 pb-5"
                style={{ backgroundColor: store.washHex }}
              >
                <div className="flex items-start justify-between gap-2">
                  {/* Monogram Badge */}
                  <div
                    className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-base font-bold tracking-tight bg-white/85"
                    style={{
                      borderColor: store.borderHex,
                      color: store.accentHex,
                    }}
                  >
                    {store.monogram}
                  </div>

                  {/* Real Distance (only when location confirmed) & Rating */}
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#474C47] tabular-nums">
                      <span className="inline-flex items-center gap-0.5">
                        <MapPin className="h-3 w-3 opacity-70" />
                        {hasConfirmedLocation
                          ? `${dist} km`
                          : lang === 'kn'
                            ? store.areaKn
                            : store.areaEn}
                      </span>
                      <span className="opacity-35">•</span>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[#1F241F]">
                        {store.rating.toFixed(1)}
                        <Star
                          className="h-3 w-3 fill-current"
                          style={{ color: store.accentHex }}
                        />
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <span
                        data-testid={`shop-live-status-${store.id}`}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase ${
                          liveStatus.isOpen
                            ? 'border-[#B9DEC5] bg-[#EAF5EE] text-[#1D5A3C]'
                            : 'border-[#F1CFC4] bg-[#FDF0EB] text-[#A23B1D]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            liveStatus.isOpen
                              ? 'bg-[#236B48] animate-pulse'
                              : 'bg-[#B84A27]'
                          }`}
                        />
                        <span>LIVE {liveStatus.isOpen ? 'OPEN' : 'CLOSED'}</span>
                      </span>
                      {isNearest && (
                        <span className="rounded-md bg-[#236B48] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          {lang === 'kn' ? 'ಅತಿ ಹತ್ತಿರ' : 'Nearest'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bilingual Store Name */}
                <div className="mt-3">
                  <h2 className="font-display text-[19px] font-semibold leading-snug text-[#1F241F]">
                    {lang === 'kn' ? store.nameKn : store.nameEn}
                  </h2>
                  <p className="font-kannada mt-0.5 text-[13px] font-medium text-[#4D524C]">
                    {lang === 'kn' ? store.nameEn : store.nameKn}
                  </p>
                </div>

                {/* Subtle Scalloped Edge transitioning into crisp white card body */}
                <div
                  className="pointer-events-none absolute inset-x-0 -bottom-[1px] h-[9px] text-white scallop-top"
                  aria-hidden="true"
                />
              </div>

              {/* Card Body — Flexbox with aligned bottom CTA */}
              <div className="flex flex-1 flex-col justify-between px-4 pt-3 pb-4">
                <div>
                  {/* 1-Line Area & Specialty Subtitle */}
                  <p className="truncate text-[13px] font-medium text-[#4E534D]">
                    <span className="font-semibold text-[#2A2F2A]">
                      {lang === 'kn' ? store.areaKn : store.areaEn}
                    </span>{' '}
                    • {lang === 'kn' ? store.specialtyKn : store.specialtyEn}
                  </p>

                  {/* Minimum Basket Order Info */}
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#5F645E] tabular-nums">
                    <ShoppingBag className="h-3 w-3 shrink-0 text-[#7A7E77]" />
                    <span>
                      {lang === 'kn'
                        ? `ಕನಿಷ್ಠ ಆರ್ಡರ್: ₹${store.minBasketOrder}`
                        : `Min basket order: ₹${store.minBasketOrder}`}
                    </span>
                  </p>

                  {/* Shop Daily Opening & Closing Timings */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-medium text-[#4E534D] tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3 w-3 shrink-0 text-[#7A7E77]" />
                      <span>
                        {lang === 'kn'
                          ? `ಸಮಯ: ${liveStatus.formattedHoursKn}`
                          : `Hours: ${liveStatus.formattedHoursEn}`}
                      </span>
                    </span>
                    {liveStatus.isManualOverride && (
                      <span
                        className={`text-[10px] font-semibold ${
                          liveStatus.isOpen
                            ? 'text-[#1E5C3E]'
                            : 'text-[#9E3C1D]'
                        }`}
                      >
                        •{' '}
                        {liveStatus.isOpen
                          ? lang === 'kn'
                            ? 'ತೆರೆದಿದೆ'
                            : 'Open by owner'
                          : lang === 'kn'
                            ? 'ಮುಚ್ಚಲಾಗಿದೆ'
                            : 'Closed by owner'}
                      </span>
                    )}
                  </div>

                  {/* Delivery Serviceability Status */}
                  <div className="mt-2">
                    {hasConfirmedLocation ? (
                      isDeliveryAvailable ? (
                        <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#CEE6D7] bg-[#EAF5EE] px-2.5 py-1 text-[11px] font-semibold text-[#1E5C3E]">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#236B48]" />
                          <span className="truncate">
                            {lang === 'kn'
                              ? 'ವಿತರಣೆ ಲಭ್ಯವಿದೆ'
                              : 'Delivery Available'}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-[#3C6E54] tabular-nums">
                            • {maxRadiusKm} km
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-[#F2D4C8] bg-[#FDF0EB] px-2.5 py-1.5">
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9E3C1D]">
                            <PackageCheck className="h-3.5 w-3.5 shrink-0 text-[#B84A27]" />
                            <span className="truncate">
                              {lang === 'kn'
                                ? 'ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ'
                                : 'Outside Delivery Area'}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[10px] font-medium text-[#7A4432] tabular-nums">
                            {lang === 'kn'
                              ? `ವಿತರಣಾ ವ್ಯಾಪ್ತಿ: ಗರಿಷ್ಠ ${maxRadiusKm} km`
                              : `Delivery radius: max ${maxRadiusKm} km`}
                          </p>
                        </div>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenLocationPicker?.();
                        }}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#DCE6DF] bg-[#F4FAF6] px-2.5 py-1 text-left text-[11px] font-semibold text-[#236B48] transition-colors hover:bg-[#EAF5EE] cursor-pointer tabular-nums"
                      >
                        <Truck className="h-3 w-3 shrink-0 text-[#236B48]" />
                        <span className="truncate">
                          {lang === 'kn'
                            ? `ವಿತರಣೆ ಪರಿಶೀಲಿಸಲು ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ (${maxRadiusKm} km)`
                            : `Select location to check delivery (${maxRadiusKm} km)`}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Basket Discount Offer */}
                  <div
                    className="mt-2.5 inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor: store.washHex,
                      color: store.accentHex,
                    }}
                  >
                    <Tag className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {lang === 'kn'
                        ? store.discountLabelKn
                        : store.discountLabelEn}
                    </span>
                  </div>
                </div>

                {/* Bottom Action Button */}
                <div className="mt-4 pt-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectStore(store.id);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all whitespace-nowrap"
                    style={
                      isActive
                        ? {
                            backgroundColor: store.accentHex,
                            color: '#FFFFFF',
                          }
                        : {
                            backgroundColor: '#F8F5EE',
                            color: '#262B26',
                            border: '1px solid #ECE7DC',
                          }
                    }
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {isActive ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          {lang === 'kn'
                            ? 'ಪ್ರಸ್ತುತ ಒಳಗಿದ್ದೀರಿ'
                            : 'Currently Inside'}
                        </>
                      ) : (
                        <>
                          {lang === 'kn' ? 'ಒಳಗೆ ಪ್ರವೇಶಿಸಿ' : 'Step Inside'}
                        </>
                      )}
                    </span>

                    {itemsInThisStore > 0 ? (
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
                        style={
                          isActive
                            ? {
                                backgroundColor: 'rgba(255,255,255,0.2)',
                                color: '#FFFFFF',
                              }
                            : {
                                backgroundColor: store.washHex,
                                color: store.accentHex,
                              }
                        }
                      >
                        {itemsInThisStore}{' '}
                        {lang === 'kn' ? 'ವಸ್ತು' : 'in bag'}
                      </span>
                    ) : (
                      <ArrowRight
                        className={`h-3.5 w-3.5 transition-transform ${
                          isActive ? 'opacity-90' : 'group-hover:translate-x-0.5'
                        }`}
                      />
                    )}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

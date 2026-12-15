import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, MapPin } from 'lucide-react';
import { StoreInfo } from '../data/stores';
import { Language, ShopOwnershipDoc } from '../types';
import { evaluateLiveShopStatus } from '../utils/shopHours';

interface CourtyardBannerProps {
  lang: Language;
  activeStore: StoreInfo;
  ownershipDoc?: ShopOwnershipDoc;
  distanceKm: number;
  hasConfirmedLocation: boolean;
  onOpenLocationPicker: () => void;
  activeStoreSubtotal: number;
  onBackToShops: () => void;
}

export const CourtyardBanner: React.FC<CourtyardBannerProps> = ({
  lang,
  activeStore,
  ownershipDoc,
  distanceKm,
  hasConfirmedLocation,
  onOpenLocationPicker,
  activeStoreSubtotal,
  onBackToShops,
}) => {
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

  const liveStatus = evaluateLiveShopStatus(activeStore, ownershipDoc, liveNow);

  const remaining = Math.max(
    0,
    activeStore.discountThreshold - activeStoreSubtotal
  );
  const progressPct = Math.min(
    100,
    Math.round((activeStoreSubtotal / activeStore.discountThreshold) * 100)
  );
  const unlocked = remaining === 0 && activeStoreSubtotal > 0;

  return (
    <section
      aria-label="Active Shop Courtyard Summary"
      className="mx-auto max-w-7xl px-4 pt-6 pb-5 sm:px-6 lg:px-8"
    >
      {/* Clear Return to Nearby Shops Navigation */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToShops}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#ECE7DC] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1F241F] shadow-[0_1px_2px_rgba(31,36,31,0.03)] transition-colors hover:border-[#D5CCB9] hover:bg-[#F8F5EE] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#236B48]" />
          <span>
            {lang === 'kn' ? 'ಹತ್ತಿರದ ಅಂಗಡಿಗಳಿಗೆ ಹಿಂತಿರುಗಿ' : 'Back to Nearby Shops'}
          </span>
        </button>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="text-xs font-medium text-[#6B7069] tabular-nums">
            {hasConfirmedLocation ? `${distanceKm} km • ` : ''}
            {lang === 'kn' ? activeStore.areaKn : activeStore.areaEn}
          </span>

          {!hasConfirmedLocation && (
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="inline-flex items-center gap-1 rounded-full border border-[#DCE6DF] bg-[#EAF5EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#236B48] hover:bg-[#DCF0E3] cursor-pointer"
            >
              <MapPin className="h-3 w-3" />
              <span>
                {lang === 'kn' ? 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ' : 'Set Location'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Slim Shop Summary Banner — Direct Product Browsing Without Early Pickup/Delivery Prompt */}
      <div className="flex flex-col gap-3.5 rounded-2xl border border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
        {/* Left: Active Shop & Address */}
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-sm font-bold"
            style={{
              backgroundColor: activeStore.washHex,
              borderColor: activeStore.borderHex,
              color: activeStore.accentHex,
            }}
          >
            {activeStore.monogram}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-display text-base font-semibold text-[#1F241F]">
                {lang === 'kn' ? activeStore.nameKn : activeStore.nameEn}
              </span>
              <span
                data-testid={`courtyard-live-status-${activeStore.id}`}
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
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#555A54] tabular-nums">
                <Clock className="h-3 w-3 shrink-0 text-[#7A7E77]" />
                <span>
                  {lang === 'kn'
                    ? liveStatus.formattedHoursKn
                    : liveStatus.formattedHoursEn}
                </span>
              </span>
              <span className="text-xs font-medium text-[#6B7069]">
                • {lang === 'kn' ? activeStore.prepTimeKn : activeStore.prepTimeEn}
              </span>
            </div>
            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-[#5F645E]">
              <MapPin className="h-3 w-3 shrink-0 text-[#868A82]" />
              <span className="truncate">
                {lang === 'kn' ? activeStore.addressKn : activeStore.addressEn}
              </span>
            </p>
          </div>
        </div>

        {/* Right: Basket Discount Progress */}
        <div className="min-w-[215px] lg:max-w-[280px] shrink-0">
          <div className="flex items-center justify-between gap-2 text-xs">
            {unlocked ? (
              <span
                className="inline-flex items-center gap-1 font-semibold"
                style={{ color: activeStore.accentHex }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {lang === 'kn'
                  ? `₹${activeStore.discountAmount} ರಿಯಾಯಿತಿ ಅನ್ವಯವಾಗಿದೆ!`
                  : `₹${activeStore.discountAmount} basket discount unlocked!`}
              </span>
            ) : (
              <span className="font-medium text-[#474C47] tabular-nums">
                {lang === 'kn'
                  ? `₹${activeStore.discountAmount} ಉಳಿಸಲು ₹${remaining} ಸೇರಿಸಿ`
                  : `Add ₹${remaining} more for ₹${activeStore.discountAmount} off`}
              </span>
            )}
            <span className="text-[11px] font-semibold text-[#7A7E77] tabular-nums">
              {progressPct}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E8E2D5]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                backgroundColor: activeStore.accentHex,
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardList,
  FileText,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Search,
  ShoppingBasket,
  User as UserIcon,
  X,
} from 'lucide-react';
import { StoreInfo } from '../data/stores';
import { useVoiceRecognition } from '../hooks/useVoiceRecognition';
import {
  AppView,
  CustomerProfile,
  Language,
  SavedAddress,
  SpeechLang,
} from '../types';

interface NavbarProps {
  lang: Language;
  onToggleLang: () => void;
  activeStore: StoreInfo;
  view: AppView;
  onGoToShops: () => void;
  onOpenShopPortal: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onVoiceListDetected: (transcript: string) => void;
  onOpenChitha: () => void;
  onOpenCustomerOrders: () => void;
  activeOrdersCount?: number;
  totalBasketCount: number;
  basketUpdateSignature?: string;
  onOpenBasket: () => void;
  customerProfile: CustomerProfile;
  activeSavedAddress: SavedAddress | null;
  hasConfirmedLocation: boolean;
  onOpenLocationPicker: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  lang,
  onToggleLang,
  activeStore,
  view,
  onGoToShops,
  onOpenShopPortal,
  searchQuery,
  onSearchChange,
  onVoiceListDetected,
  onOpenChitha,
  onOpenCustomerOrders,
  activeOrdersCount = 0,
  totalBasketCount,
  basketUpdateSignature,
  onOpenBasket,
  customerProfile,
  activeSavedAddress,
  hasConfirmedLocation,
  onOpenLocationPicker,
  onOpenProfile,
  onLogout,
}) => {
  const [speechLang, setSpeechLang] = useState<SpeechLang>(
    lang === 'kn' ? 'kn-IN' : 'en-IN'
  );
  const [badgeBounceTick, setBadgeBounceTick] = useState(0);
  const prevBasketSigRef = useRef<string | null>(null);

  const effectiveBasketSig = basketUpdateSignature ?? String(totalBasketCount);
  useEffect(() => {
    if (prevBasketSigRef.current === null) {
      prevBasketSigRef.current = effectiveBasketSig;
      return;
    }
    if (prevBasketSigRef.current !== effectiveBasketSig) {
      prevBasketSigRef.current = effectiveBasketSig;
      setBadgeBounceTick((t) => t + 1);
    }
  }, [effectiveBasketSig]);

  useEffect(() => {
    setSpeechLang((prev) =>
      prev === 'hi-IN' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-IN'
    );
  }, [lang]);

  const voice = useVoiceRecognition({
    speechLang,
    onFinalTranscript: (transcript) => {
      const hasMultipleItems =
        /,|;|\band\b|\baur\b|\bmattu\b|और|ಮತ್ತು/i.test(transcript) ||
        transcript.split(/\s+/).length >= 4;
      if (hasMultipleItems) {
        onVoiceListDetected(transcript);
      } else {
        onSearchChange(transcript);
        onVoiceListDetected(transcript);
      }
    },
  });

  const cycleSpeechLang = () => {
    setSpeechLang((prev) =>
      prev === 'en-IN' ? 'kn-IN' : prev === 'kn-IN' ? 'hi-IN' : 'en-IN'
    );
  };

  const speechLangShort =
    speechLang === 'kn-IN' ? 'ಕ' : speechLang === 'hi-IN' ? 'हि' : 'EN';

  return (
    <header className="sticky top-0 z-40 border-b border-[#ECE7DC] bg-[#FCFBF7]/92 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-[68px] items-center justify-between gap-3">
          {/* Left: Logo + Active Shop indicator */}
          <div className="flex min-w-0 items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoToShops}
              className="group flex items-center gap-2.5 text-left focus:outline-none"
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold transition-transform group-hover:scale-[1.03]"
                style={{
                  backgroundColor: activeStore.washHex,
                  borderColor: activeStore.borderHex,
                  color: activeStore.accentHex,
                }}
                aria-hidden="true"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 10.5C3 7.5 5.5 5 12 5s9 2.5 9 5.5" />
                  <path d="M5 10.5V19h14v-8.5" />
                  <path d="M9.5 19v-5a2.5 2.5 0 0 1 5 0v5" />
                </svg>
              </span>
              <div className="leading-none">
                <span className="font-display block text-[20px] font-semibold tracking-tight text-[#1F241F]">
                  KiranaSetu
                </span>
                <span className="font-kannada hidden text-[11px] font-medium text-[#6B7069] sm:block mt-0.5">
                  {lang === 'kn' ? 'ಕಿರಾಣಾ ಸೇತು • ಶಿವಮೊಗ್ಗ' : 'Neighborhood Kirana'}
                </span>
              </div>
            </button>

            <div className="hidden h-5 w-px bg-[#E5DEC9] lg:block" />

            {/* Blinkit/Zepto-style Delivery Location Selector */}
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="hidden items-center gap-2 rounded-xl border border-[#DCE6DF] bg-[#F4FAF6] px-2.5 py-1.5 text-left transition-colors hover:border-[#236B48]/45 hover:bg-[#EAF5EE] lg:flex max-w-[230px] shrink-0 cursor-pointer"
              title={
                activeSavedAddress?.formattedAddress ||
                customerProfile.address ||
                (lang === 'kn'
                  ? 'ವಿತರಣಾ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
                  : 'Select delivery location')
              }
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#236B48]" />
              <div className="min-w-0 leading-tight">
                <span className="flex items-center gap-1 text-[11px] font-bold text-[#1F241F]">
                  <span className="truncate">
                    {activeSavedAddress
                      ? activeSavedAddress.label
                      : hasConfirmedLocation
                        ? lang === 'kn'
                          ? 'ಪ್ರಸ್ತುತ ಸ್ಥಳ'
                          : 'Current Location'
                        : lang === 'kn'
                          ? 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ'
                          : 'Select Location'}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0 text-[#236B48]" />
                </span>
                <span className="block truncate text-[10px] text-[#5F645E]">
                  {activeSavedAddress
                    ? activeSavedAddress.area ||
                      activeSavedAddress.city ||
                      activeSavedAddress.formattedAddress
                    : customerProfile.address
                      ? customerProfile.address
                      : lang === 'kn'
                        ? 'ಹತ್ತಿರದ ಅಂಗಡಿಗಳಿಗಾಗಿ ಪಿನ್ ಇರಿಸಿ'
                        : 'Set address for nearby shops'}
                </span>
              </div>
            </button>

            {view === 'catalogue' ? (
              <button
                type="button"
                onClick={onGoToShops}
                className="hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 xl:flex whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: activeStore.washHex,
                  borderColor: activeStore.borderHex,
                  color: activeStore.accentHex,
                }}
              >
                <span>{lang === 'kn' ? activeStore.nameKn : activeStore.nameEn}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenShopPortal}
                className="hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 xl:flex whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: activeStore.washHex,
                  borderColor: activeStore.borderHex,
                  color: activeStore.accentHex,
                }}
              >
                <span>
                  {lang === 'kn' ? 'ಶಾಪ್ ಪೋರ್ಟಲ್ ತೆರೆಯಿರಿ' : 'Shop Portal'}
                </span>
              </button>
            )}
          </div>

          {/* Center: Bilingual Search Bar + Voice Typing Mic */}
          <div className="relative hidden flex-1 max-w-md md:block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={voice.isListening && voice.interimText ? voice.interimText : searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                voice.isListening
                  ? lang === 'kn'
                    ? 'ಮಾತನಾಡಿ (ಅಕ್ಕಿ, ಬೇಳೆ, ಬೆಲ್ಲ)...'
                    : 'Listening... speak grocery items'
                  : lang === 'kn'
                    ? 'ದಿನಸಿ ಹುಡುಕಿ ಅಥವಾ ಮೈಕ್ ಒತ್ತಿ (ಅಕ್ಕಿ, ಬೆಲ್ಲ, Rice)...'
                    : 'Search or tap mic (EN, ಕನ್ನಡ, हिन्दी)...'
              }
              aria-label="Search groceries in English, Kannada, or Hindi"
              className="w-full rounded-full border border-[#E5DFD3] bg-white py-2 pl-10 pr-24 text-sm text-[#1F241F] placeholder:text-[#8A8E86] shadow-[0_1px_2px_rgba(31,36,31,0.03)] transition-colors focus:border-[#236B48] focus:outline-none focus:ring-2 focus:ring-[#236B48]/10"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {searchQuery && !voice.isListening && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="rounded-full p-1 text-[#7A7E77] hover:bg-[#F3EFE6] hover:text-[#1F241F]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={cycleSpeechLang}
                title="Switch voice language (EN / ಕನ್ನಡ / हिन्दी)"
                className="rounded-full border border-[#ECE7DC] bg-[#F8F5EE] px-1.5 py-0.5 text-[10px] font-bold text-[#535852] hover:bg-[#EFEAE0]"
              >
                {speechLangShort}
              </button>
              <button
                type="button"
                onClick={voice.toggleListening}
                aria-label={voice.isListening ? 'Stop voice typing' : 'Start voice typing'}
                title={
                  voice.isListening
                    ? 'Stop voice typing'
                    : 'Speak grocery items (EN / ಕನ್ನಡ / हिन्दी)'
                }
                className="flex h-7 w-7 items-center justify-center rounded-full transition-colors"
                style={
                  voice.isListening
                    ? { backgroundColor: '#B84A27', color: '#FFFFFF' }
                    : {
                        backgroundColor: activeStore.washHex,
                        color: activeStore.accentHex,
                      }
                }
              >
                {voice.isListening ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            {voice.error && (
              <div className="absolute inset-x-0 top-full z-30 mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-[11px] text-[#8E3519] shadow-sm">
                <span>{voice.error}</span>
                <button
                  type="button"
                  onClick={voice.clearError}
                  aria-label="Dismiss voice notice"
                  className="shrink-0 text-[#B84A27]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Right: Language Toggle, Upload Chitha, My Orders, Customer Profile, Logout, Basket */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Live EN / ಕನ್ನಡ Toggle */}
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex h-9 items-center rounded-full border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-xs font-semibold transition-colors hover:border-[#D5CCB9] whitespace-nowrap shrink-0"
              aria-label="Toggle language between English and Kannada"
            >
              <span
                className={`rounded-full px-2.5 py-1 transition-all ${
                  lang === 'en'
                    ? 'bg-white text-[#1F241F] shadow-xs'
                    : 'text-[#6B7069]'
                }`}
              >
                EN
              </span>
              <span
                className={`font-kannada rounded-full px-2.5 py-1 transition-all ${
                  lang === 'kn'
                    ? 'bg-white text-[#1F241F] shadow-xs'
                    : 'text-[#6B7069]'
                }`}
              >
                ಕನ್ನಡ
              </span>
            </button>

            {/* Upload Chitha Modal Button */}
            <button
              type="button"
              onClick={onOpenChitha}
              className="relative inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-white px-3 text-xs font-semibold text-[#1F241F] shadow-[0_1px_2px_rgba(31,36,31,0.03)] transition-colors hover:border-[#236B48]/40 hover:bg-[#F8F5EE] whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5 text-[#236B48]" />
              <span className="hidden sm:inline">
                {lang === 'kn' ? 'ಚೀಟಿ ಅಪ್‌ಲೋಡ್' : 'Upload Chitha'}
              </span>
            </button>

            {/* My Orders Live Tracking Button */}
            <button
              type="button"
              onClick={onOpenCustomerOrders}
              className="relative inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-white px-3 text-xs font-semibold text-[#535852] transition-colors hover:bg-[#F8F5EE] whitespace-nowrap shrink-0"
              title={
                lang === 'kn'
                  ? 'ನನ್ನ ಆರ್ಡರ್‌ಗಳನ್ನು ಟ್ರ್ಯಾಕ್ ಮಾಡಿ'
                  : 'Track your live Kirana orders'
              }
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#236B48]" />
              <span className="hidden sm:inline">
                {lang === 'kn' ? 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು' : 'My Orders'}
              </span>
              {activeOrdersCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EAF5EE] px-1 text-[10px] font-bold text-[#236B48] tabular-nums">
                  {activeOrdersCount}
                </span>
              )}
            </button>

            {/* Customer Profile Management Button (Strictly Customer Role) */}
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-white px-3 text-xs font-semibold text-[#1F241F] transition-colors hover:bg-[#F8F5EE] whitespace-nowrap shrink-0 max-w-[140px]"
              title={
                lang === 'kn'
                  ? 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ನಿರ್ವಹಿಸಿ'
                  : 'Manage your customer profile'
              }
            >
              <UserIcon className="h-3.5 w-3.5 text-[#236B48] shrink-0" />
              <span className="hidden sm:inline truncate">
                {customerProfile.name || customerProfile.email}
              </span>
            </button>

            {/* Logout Button */}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5DFD3] bg-white text-[#5F645E] transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 shrink-0"
              title={lang === 'kn' ? 'ಲಾಗ್ ಔಟ್' : 'Log Out'}
              aria-label="Log Out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>

            {/* Basket Button */}
            <button
              type="button"
              onClick={onOpenBasket}
              className="inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-all hover:opacity-95 whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(31,36,31,0.05)]"
              style={{
                backgroundColor: activeStore.accentHex,
                borderColor: activeStore.accentHex,
                color: '#FFFFFF',
              }}
            >
              <ShoppingBasket className="h-4 w-4" />
              <span className="hidden sm:inline">
                {lang === 'kn' ? 'ಬುಟ್ಟಿ' : 'Basket'}
              </span>
              <span
                key={badgeBounceTick}
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white/20 px-1.5 text-[11px] font-bold tabular-nums ${
                  badgeBounceTick > 0 ? 'animate-basket-badge-bounce' : ''
                }`}
              >
                {totalBasketCount}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Delivery Location Bar + Search Bar */}
        <div className="pb-3 md:hidden space-y-2">
          <button
            type="button"
            onClick={onOpenLocationPicker}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#DCE6DF] bg-[#F4FAF6] px-3 py-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#236B48]" />
              <span className="truncate text-xs font-semibold text-[#1F241F]">
                {activeSavedAddress
                  ? `${activeSavedAddress.label} • ${activeSavedAddress.area || activeSavedAddress.formattedAddress}`
                  : hasConfirmedLocation
                    ? lang === 'kn'
                      ? 'ಪ್ರಸ್ತುತ GPS ಸ್ಥಳ ಸಕ್ರಿಯವಾಗಿದೆ'
                      : 'Using Current Location — Tap to save address'
                    : lang === 'kn'
                      ? 'ವಿತರಣಾ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
                      : 'Select Delivery Location'}
              </span>
            </div>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#236B48]" />
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={voice.isListening && voice.interimText ? voice.interimText : searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                voice.isListening
                  ? 'Listening...'
                  : lang === 'kn'
                    ? 'ದಿನಸಿ ಹುಡುಕಿ ಅಥವಾ ಮೈಕ್ ಒತ್ತಿ...'
                    : 'Search or tap mic (EN / ಕನ್ನಡ / हिन्दी)...'
              }
              className="w-full rounded-full border border-[#E5DFD3] bg-white py-2 pl-10 pr-24 text-sm text-[#1F241F] placeholder:text-[#8A8E86] focus:border-[#236B48] focus:outline-none"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {searchQuery && !voice.isListening && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="rounded-full p-1 text-[#7A7E77]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={cycleSpeechLang}
                className="rounded-full border border-[#ECE7DC] bg-[#F8F5EE] px-1.5 py-0.5 text-[10px] font-bold text-[#535852]"
              >
                {speechLangShort}
              </button>
              <button
                type="button"
                onClick={voice.toggleListening}
                aria-label="Voice typing"
                className="flex h-7 w-7 items-center justify-center rounded-full"
                style={
                  voice.isListening
                    ? { backgroundColor: '#B84A27', color: '#FFFFFF' }
                    : {
                        backgroundColor: activeStore.washHex,
                        color: activeStore.accentHex,
                      }
                }
              >
                {voice.isListening ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
          {voice.error && (
            <p className="mt-1.5 text-[11px] text-[#B84A27]">{voice.error}</p>
          )}
        </div>
      </div>
    </header>
  );
};

import { StoreInfo } from '../data/stores';
import { Language, ShopOwnershipDoc, ShopStatusMode } from '../types';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidHHMM(value: string | undefined | null): value is string {
  return typeof value === 'string' && HHMM_REGEX.test(value.trim());
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * Formats 24-hour "HH:MM" into a clean 12-hour label such as "7:00 AM" or "9:30 PM".
 */
export function formatTime12h(hhmm: string, lang: Language = 'en'): string {
  if (!isValidHHMM(hhmm)) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const hours24 = Number(hStr);
  const minutes = Number(mStr);
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minPadded = String(minutes).padStart(2, '0');
  if (lang === 'kn') {
    return `${hours12}:${minPadded} ${period}`;
  }
  return `${hours12}:${minPadded} ${period}`;
}

/**
 * Evaluates whether `now` falls inside the daily `[openingTime, closingTime)` schedule.
 * Supports both same-day windows (e.g. 07:00–21:30) and overnight windows (e.g. 08:00–01:00).
 */
export function isWithinSchedule(
  openingTime: string,
  closingTime: string,
  now: Date = new Date()
): boolean {
  if (!isValidHHMM(openingTime) || !isValidHHMM(closingTime)) {
    return true;
  }
  const openMinutes = parseTimeToMinutes(openingTime);
  const closeMinutes = parseTimeToMinutes(closingTime);
  if (openMinutes === closeMinutes) {
    return false;
  }
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (closeMinutes > openMinutes) {
    return nowMinutes >= openMinutes && nowMinutes < closeMinutes;
  }
  // Overnight window (e.g. 10:00 -> 01:00)
  return nowMinutes >= openMinutes || nowMinutes < closeMinutes;
}

export interface LiveShopStatusInfo {
  openingTime: string;
  closingTime: string;
  manualStatus: ShopStatusMode;
  scheduledOpen: boolean;
  isOpen: boolean;
  isManualOverride: boolean;
  formattedHoursEn: string;
  formattedHoursKn: string;
}

/**
 * Computes real-time shop OPEN/CLOSED status combining:
 * 1. Owner's explicit manual override ('open' | 'closed'), if set
 * 2. Automatic real-time schedule evaluation against openingTime & closingTime ('auto')
 */
export function evaluateLiveShopStatus(
  store: StoreInfo,
  ownershipDoc?: ShopOwnershipDoc | null,
  now: Date = new Date()
): LiveShopStatusInfo {
  const openingTime = isValidHHMM(ownershipDoc?.openingTime)
    ? ownershipDoc.openingTime.trim()
    : store.defaultOpeningTime;
  const closingTime = isValidHHMM(ownershipDoc?.closingTime)
    ? ownershipDoc.closingTime.trim()
    : store.defaultClosingTime;
  const manualStatus: ShopStatusMode =
    ownershipDoc?.manualStatus === 'open' ||
    ownershipDoc?.manualStatus === 'closed'
      ? ownershipDoc.manualStatus
      : 'auto';

  const scheduledOpen = isWithinSchedule(openingTime, closingTime, now);
  const isOpen =
    manualStatus === 'open'
      ? true
      : manualStatus === 'closed'
        ? false
        : scheduledOpen;

  const formattedRangeEn = `${formatTime12h(openingTime, 'en')} – ${formatTime12h(closingTime, 'en')}`;
  const formattedRangeKn = `${formatTime12h(openingTime, 'kn')} – ${formatTime12h(closingTime, 'kn')}`;

  return {
    openingTime,
    closingTime,
    manualStatus,
    scheduledOpen,
    isOpen,
    isManualOverride: manualStatus !== 'auto',
    formattedHoursEn: formattedRangeEn,
    formattedHoursKn: formattedRangeKn,
  };
}

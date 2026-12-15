import QRCode from 'qrcode';
import type { UpiChannel } from '../types';

export const SUPPORTED_UPI_APPS = [
  'Google Pay',
  'PhonePe',
  'Paytm',
  'BHIM UPI',
  'Other UPI Apps',
] as const;

/**
 * Validates standard NPCI UPI VPA / UPI ID format (e.g. shopname@okaxis, store@ybl, merchant@upi).
 */
export function isValidMerchantUpiId(vpa: string): boolean {
  const clean = vpa.trim();
  if (clean.length < 5 || clean.length > 100) return false;
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(clean);
}

/**
 * Normalizes a customer-submitted UPI Transaction Reference Number (UTR) to uppercase alphanumeric.
 */
export function normalizeUtrNumber(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Validates a UPI Transaction Reference Number (UTR / UPI Ref No.).
 * Standard Indian UPI UTRs are 12 numeric digits, while some bank/app refs use 8–35 alphanumeric chars.
 */
export function isValidUtrNumber(raw: string): boolean {
  const normalized = normalizeUtrNumber(raw);
  return /^[A-Z0-9]{8,35}$/.test(normalized);
}

/**
 * Generates a unique order reference number (e.g. KS-482917) suitable for UPI `tr` & `tn` parameters.
 */
export function generateUniqueOrderNumber(): string {
  const suffix = Math.floor(100000 + Math.random() * 900000);
  return `KS-${suffix}`;
}

/**
 * Formats an INR bill amount cleanly for display (keeps exact paise when non-zero, drops .00 for whole rupees).
 */
export function formatExactInr(amount: number): string {
  const rounded = Math.round(Math.max(0, Number(amount) || 0) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/**
 * Formats an exact positive INR amount as NPCI-standard 2-decimal `am` parameter (e.g. "245.50").
 */
export function formatUpiAmountParam(amount: number): string {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('Order amount must be greater than zero.');
  }
  return (Math.round(numericAmount * 100) / 100).toFixed(2);
}

export interface BuildUpiPaymentUriParams {
  merchantUpiId: string;
  merchantName: string;
  amount: number;
  orderRef: string;
  note?: string;
}

function buildDynamicUpiQueryParts(params: BuildUpiPaymentUriParams): string[] {
  const pa = params.merchantUpiId.trim();
  if (!isValidMerchantUpiId(pa)) {
    throw new Error('Invalid merchant UPI ID configured.');
  }
  const pn = (params.merchantName.trim() || 'KiranaSetu Store').slice(0, 80);
  const am = formatUpiAmountParam(params.amount);
  const tr = params.orderRef.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35);
  if (!tr) {
    throw new Error('Order reference is required for dynamic UPI payment.');
  }
  const tn = (params.note?.trim() || `KiranaSetu Order ${tr}`).slice(0, 80);

  // Encode spaces as %20 (preferred over '+' across Google Pay, PhonePe, Paytm, and BHIM)
  return [
    `pa=${encodeURIComponent(pa)}`,
    `pn=${encodeURIComponent(pn)}`,
    `am=${encodeURIComponent(am)}`,
    'cu=INR',
    `tr=${encodeURIComponent(tr)}`,
    `tn=${encodeURIComponent(tn)}`,
  ];
}

/**
 * Builds an open-amount merchant UPI URI (no hardcoded or fixed amount) for merchant QR previews.
 */
export function buildMerchantUpiQrUri(params: {
  merchantUpiId: string;
  merchantName: string;
}): string {
  const pa = params.merchantUpiId.trim();
  if (!isValidMerchantUpiId(pa)) {
    throw new Error('Invalid merchant UPI ID configured.');
  }
  const pn = (params.merchantName.trim() || 'KiranaSetu Store').slice(0, 80);
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&cu=INR`;
}

/**
 * Builds an NPCI-standard dynamic UPI payment URI:
 * upi://pay?pa=<merchantUpiId>&pn=<merchantName>&am=<exactAmount>&cu=INR&tr=<orderRef>&tn=<note>
 */
export function buildUpiPaymentUri(params: BuildUpiPaymentUriParams): string {
  const queryParts = buildDynamicUpiQueryParts(params);
  return `upi://pay?${queryParts.join('&')}`;
}

/**
 * Builds a direct mobile deep link for a selected UPI app while preserving the exact NPCI payment parameters.
 * Falls back to universal `upi://pay?...` intent for "Other UPI Apps" so the mobile OS chooser lists all installed UPI apps.
 */
export function buildUpiAppDeepLink(
  channel: UpiChannel,
  params: BuildUpiPaymentUriParams,
  options?: { isIos?: boolean }
): string {
  const query = buildDynamicUpiQueryParts(params).join('&');
  switch (channel) {
    case 'Google Pay':
      return options?.isIos
        ? `gpay://upi/pay?${query}`
        : `tez://upi/pay?${query}`;
    case 'PhonePe':
      return `phonepe://pay?${query}`;
    case 'Paytm':
      return `paytmmp://pay?${query}`;
    case 'BHIM UPI':
      return `bhim://upi/pay?${query}`;
    case 'Other UPI Apps':
    case 'UPI ID / QR':
    default:
      return `upi://pay?${query}`;
  }
}

/**
 * Parses standard NPCI query parameters from a `upi://pay?...` or app-specific UPI URI.
 */
export function parseUpiPaymentUri(uri: string): Record<string, string> {
  const qIndex = uri.indexOf('?');
  if (qIndex === -1) return {};
  const search = new URLSearchParams(uri.slice(qIndex + 1));
  const result: Record<string, string> = {};
  search.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

/**
 * Detects whether the user is on a mobile/touch device so checkout chooses the
 * mobile UPI app intent flow vs desktop scannable dynamic QR flow.
 */
export function detectMobileDevice(): { isMobile: boolean; isIos: boolean } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isMobile: false, isIos: false };
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobileUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isCoarseNarrowViewport =
    Boolean(window.matchMedia?.('(pointer: coarse)').matches) &&
    window.innerWidth <= 900;
  return {
    isMobile: isMobileUa || isIos || isCoarseNarrowViewport,
    isIos,
  };
}

/**
 * Generates a crisp, scannable dynamic UPI QR code Data URL directly in the browser.
 */
export async function generateUpiQrDataUrl(upiUri: string): Promise<string> {
  return QRCode.toDataURL(upiUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1F241F',
      light: '#FFFFFF',
    },
  });
}

const ALLOWED_SCREENSHOT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads an optional customer UPI payment screenshot to the authenticated server endpoint
 * and returns a safe relative URL (`/assets/payment-proofs/...`) for Firestore order storage.
 */
export async function uploadPaymentScreenshot(
  firebaseIdToken: string,
  file: File
): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_SCREENSHOT_TYPES.has(mime)) {
    throw new Error('Please choose a JPG, PNG, or WEBP screenshot image.');
  }
  if (file.size <= 0 || file.size > MAX_SCREENSHOT_BYTES) {
    throw new Error('Payment screenshot must be under 4 MB.');
  }

  const dataUrl = await readFileAsDataUrl(file);
  const res = await fetch('/api/payments/upload-proof', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({
      imageBase64: dataUrl,
      mimeType: mime,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!res.ok || typeof payload.url !== 'string') {
    throw new Error(
      payload.error || 'Could not upload payment screenshot. Please try again.'
    );
  }
  return payload.url;
}

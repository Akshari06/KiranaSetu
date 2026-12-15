import { STORE_MAP, StoreId } from '../data/stores';

export interface UrlShopTamperResult {
  hasShopParam: boolean;
  requestedShopRaw: string | null;
  requestedShopId: StoreId | null;
  isUnknownShopId: boolean;
}

const SHOP_PARAM_KEYS = ['shopId', 'storeId', 'shop', 'store', 'ownerShopId'] as const;

/**
 * Inspects URL pathname, query string, and hash for any shop/store selector parameter.
 * Used to detect and block URL manipulation attempts when a shop owner is logged in.
 */
export function inspectUrlForShopOverride(
  hrefOrLocation?: { pathname?: string; search?: string; hash?: string }
): UrlShopTamperResult {
  const pathname = hrefOrLocation?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '');
  const search = hrefOrLocation?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const hash = hrefOrLocation?.hash ?? (typeof window !== 'undefined' ? window.location.hash : '');

  let rawCandidate: string | null = null;

  // 1. Query string checks (?shopId=..., ?storeId=..., ?shop=..., ?store=...)
  if (search) {
    const params = new URLSearchParams(search);
    for (const key of SHOP_PARAM_KEYS) {
      const val = params.get(key);
      if (val && val.trim()) {
        rawCandidate = val.trim();
        break;
      }
    }
  }

  // 2. Pathname checks (/shops/:shopId, /shop/:shopId, /owner/:shopId, /store/:shopId)
  if (!rawCandidate && pathname) {
    const pathMatch = pathname.match(/\/(?:shops?|stores?|owner)\/([^/?#]+)/i);
    if (pathMatch?.[1]) {
      rawCandidate = decodeURIComponent(pathMatch[1]).trim();
    }
  }

  // 3. Hash checks (#/shops/:shopId or #shopId=...)
  if (!rawCandidate && hash) {
    const cleanHash = hash.replace(/^#/, '');
    if (cleanHash.includes('=')) {
      const hashQuery = cleanHash.includes('?')
        ? cleanHash.slice(cleanHash.indexOf('?') + 1)
        : cleanHash;
      const hashParams = new URLSearchParams(hashQuery);
      for (const key of SHOP_PARAM_KEYS) {
        const val = hashParams.get(key);
        if (val && val.trim()) {
          rawCandidate = val.trim();
          break;
        }
      }
    }
    if (!rawCandidate) {
      const hashPathMatch = cleanHash.match(/\/?(?:shops?|stores?|owner)\/([^/?#]+)/i);
      if (hashPathMatch?.[1]) {
        rawCandidate = decodeURIComponent(hashPathMatch[1]).trim();
      }
    }
  }

  if (!rawCandidate) {
    return {
      hasShopParam: false,
      requestedShopRaw: null,
      requestedShopId: null,
      isUnknownShopId: false,
    };
  }

  const normalized = rawCandidate.toLowerCase() as StoreId;
  const isKnown = Boolean(STORE_MAP[normalized]);
  return {
    hasShopParam: true,
    requestedShopRaw: rawCandidate,
    requestedShopId: isKnown ? normalized : null,
    isUnknownShopId: !isKnown,
  };
}

/**
 * Evaluates whether an authenticated shop owner is authorized to view/access
 * the URL-requested shop. Any mismatch or unknown shop ID is rejected (403 Forbidden).
 */
export function isUrlShopAccessForbidden(
  ownedShopId: StoreId | null,
  tamperResult: UrlShopTamperResult
): boolean {
  if (!tamperResult.hasShopParam) return false;
  if (tamperResult.isUnknownShopId) return true;
  if (!ownedShopId) return true;
  return tamperResult.requestedShopId !== ownedShopId;
}

/**
 * Strips any tampered shop/store query/path/hash override and resets URL to '/'.
 */
export function clearUrlShopOverride(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    for (const key of SHOP_PARAM_KEYS) {
      url.searchParams.delete(key);
    }
    if (/\/(?:shops?|stores?|owner)\//i.test(url.pathname)) {
      url.pathname = '/';
    }
    if (/\/?(?:shops?|stores?|owner)\//i.test(url.hash) || SHOP_PARAM_KEYS.some((k) => url.hash.includes(`${k}=`))) {
      url.hash = '';
    }
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  } catch {
    // Ignore history replace failures in restricted contexts
  }
}

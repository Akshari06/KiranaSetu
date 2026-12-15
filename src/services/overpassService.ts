import { computeDistanceKm, STORES } from '../data/stores';
import {
  Language,
  OsmDiscoveredShop,
  OsmDiscoveryFilter,
  OsmShopCategory,
} from '../types';

/** Strictly relevant OpenStreetMap shop=* values supported by KiranaSetu */
const ALLOWED_OSM_SHOP_CATEGORIES = new Set<OsmShopCategory>([
  'convenience',
  'grocery',
  'supermarket',
]);

/** Kirana & grocery categories only (excludes general stores, supermarkets, and unrelated businesses) */
export const KIRANA_OSM_CATEGORIES = new Set<OsmShopCategory>([
  'convenience',
  'grocery',
]);

export function isKiranaOsmCategory(category: OsmShopCategory): boolean {
  return KIRANA_OSM_CATEGORIES.has(category);
}

/**
 * Separates Kirana/Grocery shops (shop=convenience, shop=grocery) from Supermarkets (shop=supermarket)
 * strictly based on their actual OpenStreetMap shop=* tag.
 */
export function filterOsmShopsByMode(
  shops: OsmDiscoveredShop[],
  filter: OsmDiscoveryFilter
): OsmDiscoveredShop[] {
  if (filter === 'supermarket') {
    return shops.filter((s) => s.category === 'supermarket');
  }
  return shops.filter((s) => KIRANA_OSM_CATEGORIES.has(s.category));
}

// Allowlisted public global Overpass API endpoints (CORS-enabled for browser tools)
const BROWSER_OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
] as const;

interface RawOverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

export interface OsmDiscoveryResult {
  shops: OsmDiscoveredShop[];
  rawElementCount: number;
  httpStatus: number | null;
  source: 'cache' | 'proxy' | 'direct';
  centerLat: number;
  centerLng: number;
  radiusKm: number;
}

interface DiscoveryCacheEntry {
  expiresAt: number;
  shops: OsmDiscoveredShop[];
  rawElementCount: number;
}

const discoveryCache = new Map<string, DiscoveryCacheEntry>();
const inFlightRequests = new Map<string, Promise<OsmDiscoveryResult>>();

const CACHE_TTL_MS = 15 * 60 * 1000;
const MIN_REQUEST_SPACING_MS = 1200;
const MAX_RETURNED_SHOPS = 50;

let lastOverpassCallAt = 0;

export function getOsmCategoryLabel(
  category: OsmShopCategory,
  lang: Language
): string {
  switch (category) {
    case 'convenience':
      return lang === 'kn' ? 'ಕನ್ವೀನಿಯನ್ಸ್ ಅಂಗಡಿ' : 'Convenience Store';
    case 'grocery':
      return lang === 'kn' ? 'ದಿನಸಿ ಅಂಗಡಿ' : 'Grocery Shop';
    case 'supermarket':
      return lang === 'kn' ? 'ಸೂಪರ್‌ಮಾರ್ಕೆಟ್' : 'Supermarket';
  }
}

export function getUnnamedOsmShopLabel(
  category: OsmShopCategory,
  lang: Language
): string {
  const cat = getOsmCategoryLabel(category, lang);
  return lang === 'kn' ? `ಹೆಸರಿಲ್ಲದ ${cat}` : `Unnamed ${cat}`;
}

function cleanTag(value: string | undefined, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeNameForDedup(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u0C80-\u0CFF]+/g, ' ')
    .trim();
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildAddressFromOsmTags(tags: Record<string, string | undefined>): {
  addressText: string | null;
  street?: string;
  area?: string;
  city?: string;
  postcode?: string;
} {
  const full = cleanTag(tags['addr:full'], 180);
  const houseNumber = cleanTag(tags['addr:housenumber'], 40);
  const houseName = cleanTag(tags['addr:housename'], 80);
  const street = cleanTag(tags['addr:street'] || tags['addr:road'], 100);
  const area = cleanTag(
    tags['addr:suburb'] ||
      tags['addr:neighbourhood'] ||
      tags['addr:place'] ||
      tags['addr:quarter'],
    100
  );
  const city = cleanTag(
    tags['addr:city'] || tags['addr:town'] || tags['addr:district'],
    80
  );
  const postcode = cleanTag(tags['addr:postcode'], 16);

  if (full) {
    return {
      addressText: full,
      street: street || undefined,
      area: area || undefined,
      city: city || undefined,
      postcode: postcode || undefined,
    };
  }

  const parts: string[] = [];
  const pushUnique = (val: string) => {
    if (!val) return;
    if (!parts.some((p) => p.toLowerCase() === val.toLowerCase())) {
      parts.push(val);
    }
  };

  pushUnique([houseNumber, houseName].filter(Boolean).join(', '));
  pushUnique(street);
  pushUnique(area);
  pushUnique(city);

  const base = parts.join(', ');
  const combined = postcode ? (base ? `${base} - ${postcode}` : postcode) : base;

  return {
    addressText: combined || null,
    street: street || undefined,
    area: area || undefined,
    city: city || undefined,
    postcode: postcode || undefined,
  };
}

function shopRichnessScore(shop: OsmDiscoveredShop): number {
  let score = 0;
  if (shop.name) score += 4;
  if (shop.addressText) score += 2;
  if (shop.openingHours) score += 1;
  return score;
}

/**
 * Converts raw Overpass API JSON elements into clean, strictly factual OsmDiscoveredShop entries.
 * Only accepts exact shop=convenience, shop=grocery, or shop=supermarket OSM tags.
 * Removes duplicate OSM markers (node+way duplicates, near-identical coordinates, or registered-store overlaps).
 * Never fabricates names, ratings, prices, phone numbers, or product availability.
 */
export function parseOverpassElements(
  elements: RawOverpassElement[],
  centerLat: number,
  centerLng: number,
  maxRadiusKm: number
): OsmDiscoveredShop[] {
  const seenIds = new Set<string>();
  const shops: OsmDiscoveredShop[] = [];

  for (const el of elements) {
    const osmType =
      el.type === 'node' || el.type === 'way' || el.type === 'relation'
        ? el.type
        : null;
    const osmId = typeof el.id === 'number' && Number.isFinite(el.id) ? el.id : null;
    if (!osmType || osmId === null) continue;

    const id = `${osmType}:${osmId}`;
    if (seenIds.has(id)) continue;

    const tags = el.tags ?? {};
    const rawShopTag = cleanTag(tags.shop, 40).toLowerCase();
    if (!ALLOWED_OSM_SHOP_CATEGORIES.has(rawShopTag as OsmShopCategory)) {
      continue;
    }
    const resolvedCategory = rawShopTag as OsmShopCategory;

    const rawLat = osmType === 'node' ? el.lat : el.center?.lat;
    const rawLng = osmType === 'node' ? el.lon : el.center?.lon;
    if (
      typeof rawLat !== 'number' ||
      typeof rawLng !== 'number' ||
      !Number.isFinite(rawLat) ||
      !Number.isFinite(rawLng) ||
      rawLat < -90 ||
      rawLat > 90 ||
      rawLng < -180 ||
      rawLng > 180
    ) {
      continue;
    }

    const distanceKm = computeDistanceKm(centerLat, centerLng, rawLat, rawLng);
    // Allow tiny 0.1 km rounding tolerance on Haversine boundary
    if (distanceKm > maxRadiusKm + 0.1) continue;

    seenIds.add(id);

    const realName =
      cleanTag(tags.name, 120) ||
      cleanTag(tags['name:en'], 120) ||
      cleanTag(tags['name:kn'], 120) ||
      cleanTag(tags.brand, 120) ||
      '';

    const normName = normalizeNameForDedup(realName);

    // Avoid duplicating any of the 4 registered KiranaSetu shops at the same storefront
    const overlapsRegistered = STORES.some((reg) => {
      const distMeters = haversineMeters(rawLat, rawLng, reg.lat, reg.lng);
      if (distMeters <= 15) return true;
      if (distMeters <= 50 && normName) {
        const regEn = normalizeNameForDedup(reg.nameEn);
        const regKn = normalizeNameForDedup(reg.nameKn);
        return normName === regEn || normName === regKn;
      }
      return false;
    });
    if (overlapsRegistered) continue;

    const { addressText, street, area, city, postcode } =
      buildAddressFromOsmTags(tags);

    const openingHours = cleanTag(tags.opening_hours, 100) || undefined;

    const candidate: OsmDiscoveredShop = {
      id,
      osmType,
      osmId,
      name: realName || null,
      displayName: realName || getUnnamedOsmShopLabel(resolvedCategory, 'en'),
      category: resolvedCategory,
      lat: Number(rawLat.toFixed(6)),
      lng: Number(rawLng.toFixed(6)),
      distanceKm,
      addressText,
      street,
      area,
      city,
      postcode,
      openingHours,
    };

    // Deduplicate nearby duplicate OSM entries (e.g., node + way building polygon for the same shop)
    const duplicateIdx = shops.findIndex((existing) => {
      const distMeters = haversineMeters(
        candidate.lat,
        candidate.lng,
        existing.lat,
        existing.lng
      );
      if (distMeters <= 18) return true;
      if (distMeters <= 50) {
        const existingNorm = normalizeNameForDedup(existing.name);
        if (normName && existingNorm && normName === existingNorm) {
          return true;
        }
      }
      return false;
    });

    if (duplicateIdx >= 0) {
      if (shopRichnessScore(candidate) > shopRichnessScore(shops[duplicateIdx])) {
        shops[duplicateIdx] = candidate;
      }
      continue;
    }

    shops.push(candidate);
  }

  return shops
    .sort((a, b) => {
      if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      // Named shops gently before unnamed ones at identical distance
      if (Boolean(a.name) !== Boolean(b.name)) return a.name ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    })
    .slice(0, MAX_RETURNED_SHOPS);
}

function buildOverpassBboxQuery(
  lat: number,
  lng: number,
  radiusMeters: number
): string {
  const latDelta = radiusMeters / 111320;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const lngDelta = radiusMeters / (111320 * cosLat);

  const south = Math.max(-90, lat - latDelta).toFixed(5);
  const north = Math.min(90, lat + latDelta).toFixed(5);
  const west = Math.max(-180, lng - lngDelta).toFixed(5);
  const east = Math.min(180, lng + lngDelta).toFixed(5);

  return `[out:json][timeout:12][bbox:${south},${west},${north},${east}];(node["shop"="convenience"];way["shop"="convenience"];node["shop"="grocery"];way["shop"="grocery"];node["shop"="supermarket"];way["shop"="supermarket"];);out center tags;`;
}

interface RawFetchOutcome {
  elements: RawOverpassElement[];
  httpStatus: number;
  source: 'proxy' | 'direct';
}

async function fetchRawOverpassElements(
  lat: number,
  lng: number,
  radiusMeters: number,
  signal?: AbortSignal
): Promise<RawFetchOutcome> {
  // Respect Overpass usage policy: space distinct outbound requests
  const waitMs = MIN_REQUEST_SPACING_MS - (Date.now() - lastOverpassCallAt);
  if (waitMs > 0) {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(resolve, waitMs);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            window.clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      }
    });
  }
  lastOverpassCallAt = Date.now();

  // 1. Primary: Server-side cached & rate-limited Overpass proxy
  //    (Avoids browser Origin rejections on mirrors and shares spatial cache across requests)
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lng: lng.toFixed(6),
    radius: String(radiusMeters),
  });
  let proxyErrorMsg: string | null = null;
  try {
    const proxyRes = await fetch(`/api/osm/nearby-shops?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    const proxyText = (await proxyRes.text()).trim();
    const looksJson = proxyText.startsWith('{') || proxyText.startsWith('[');
    if (proxyRes.ok && looksJson) {
      const proxyData = JSON.parse(proxyText) as {
        elements?: RawOverpassElement[];
      };
      if (Array.isArray(proxyData.elements)) {
        return {
          elements: proxyData.elements,
          httpStatus: proxyRes.status,
          source: 'proxy',
        };
      }
    } else if (looksJson) {
      try {
        const errBody = JSON.parse(proxyText) as { error?: unknown };
        if (typeof errBody?.error === 'string' && errBody.error.trim()) {
          proxyErrorMsg = errBody.error.trim();
        }
      } catch {
        // Ignore malformed JSON
      }
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('Aborted', 'AbortError');
    }
    // Fall through to browser-direct Overpass fallback below
  }

  // 2. Fallback: Browser-direct CORS-simple POST to public Overpass mirrors
  const ql = buildOverpassBboxQuery(lat, lng, radiusMeters);
  const formBody = `data=${encodeURIComponent(ql)}`;

  for (const endpoint of BROWSER_OVERPASS_ENDPOINTS) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const timeoutController = new AbortController();
    const timer = window.setTimeout(() => timeoutController.abort(), 7500);
    const onParentAbort = () => timeoutController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: formBody,
        signal: timeoutController.signal,
      });

      if (!res.ok) continue;
      const text = await res.text();
      if (!text.trim().startsWith('{')) continue;
      const parsed = JSON.parse(text) as { elements?: RawOverpassElement[] };
      if (Array.isArray(parsed.elements)) {
        return {
          elements: parsed.elements,
          httpStatus: res.status,
          source: 'direct',
        };
      }
    } catch (err) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      void err;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw new Error(
    proxyErrorMsg ||
      'OpenStreetMap nearby shop discovery is temporarily busy. Please try again in a moment.'
  );
}

export interface DiscoverOsmShopsParams {
  lat: number;
  lng: number;
  radiusKm?: number;
  signal?: AbortSignal;
  forceRefresh?: boolean;
}

function raceWithAbortSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Discovers real nearby kirana / grocery / convenience / supermarket / general shops
 * from OpenStreetMap via the Overpass API and returns diagnostic metadata alongside results.
 */
export async function discoverNearbyOsmShopsDetailed({
  lat,
  lng,
  radiusKm = 3,
  signal,
  forceRefresh = false,
}: DiscoverOsmShopsParams): Promise<OsmDiscoveryResult> {
  const safeRadiusKm = Math.max(0.5, Math.min(5, radiusKm));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return {
      shops: [],
      rawElementCount: 0,
      httpStatus: 400,
      source: 'cache',
      centerLat: lat,
      centerLng: lng,
      radiusKm: safeRadiusKm,
    };
  }

  const radiusMeters = Math.round(safeRadiusKm * 1000);
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${radiusMeters}`;

  if (!forceRefresh) {
    const cached = discoveryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const recalc = cached.shops
        .map((s) => ({
          ...s,
          distanceKm: computeDistanceKm(lat, lng, s.lat, s.lng),
        }))
        .filter((s) => s.distanceKm <= safeRadiusKm + 0.1)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      return {
        shops: recalc,
        rawElementCount: cached.rawElementCount,
        httpStatus: 200,
        source: 'cache',
        centerLat: lat,
        centerLng: lng,
        radiusKm: safeRadiusKm,
      };
    }

    const pending = inFlightRequests.get(cacheKey);
    if (pending) {
      return raceWithAbortSignal(pending, signal);
    }
  }

  // IMPORTANT: Do NOT bind the shared in-flight request to a single caller's AbortSignal,
  // so re-renders or parallel components (e.g. map + modal) never poison each other with AbortError.
  const requestPromise: Promise<OsmDiscoveryResult> = (async () => {
    const outcome = await fetchRawOverpassElements(lat, lng, radiusMeters);
    const parsed = parseOverpassElements(outcome.elements, lat, lng, safeRadiusKm);

    if (discoveryCache.size > 60) {
      discoveryCache.clear();
    }
    discoveryCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      shops: parsed,
      rawElementCount: outcome.elements.length,
    });
    return {
      shops: parsed,
      rawElementCount: outcome.elements.length,
      httpStatus: outcome.httpStatus,
      source: outcome.source,
      centerLat: lat,
      centerLng: lng,
      radiusKm: safeRadiusKm,
    };
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  requestPromise.finally(() => {
    if (inFlightRequests.get(cacheKey) === requestPromise) {
      inFlightRequests.delete(cacheKey);
    }
  });

  return raceWithAbortSignal(requestPromise, signal);
}

/**
 * Convenience wrapper returning only the parsed OsmDiscoveredShop[] list.
 */
export async function discoverNearbyOsmShops(
  params: DiscoverOsmShopsParams
): Promise<OsmDiscoveredShop[]> {
  const result = await discoverNearbyOsmShopsDetailed(params);
  return result.shops;
}

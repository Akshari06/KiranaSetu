import { computeDistanceKm, STORES } from '../data/stores';
import {
  AddressFormFields,
  GoogleShopCategory,
  Language,
  NearbyGoogleShop,
  NearbyShopFilter,
} from '../types';
import { PlaceSearchCandidate } from './locationService';

/**
 * Places API (New) service for KiranaSetu.
 * Uses only modern promise-based Place.searchNearby() and Place.searchByText()
 * via useMapsLibrary('places') — zero legacy PlacesService or AutocompleteService calls.
 * Docs: https://developers.google.com/maps/documentation/javascript/nearby-search?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */

const INCLUDED_PRIMARY_TYPES: GoogleShopCategory[] = [
  'grocery_store',
  'supermarket',
  'convenience_store',
];

const ALLOWED_GOOGLE_SHOP_TYPES = new Set<string>(INCLUDED_PRIMARY_TYPES);

const KIRANA_GOOGLE_TYPES = new Set<GoogleShopCategory>([
  'grocery_store',
  'convenience_store',
]);

const DEFAULT_BIAS_CENTER = { lat: 13.9325, lng: 75.5648 };
const CACHE_TTL_MS = 20 * 60 * 1000; // 20-minute session cache to conserve demo quota
const MAX_CACHE_ENTRIES = 60;
const MAX_RETURNED_SHOPS = 20;

interface NearbyCacheEntry {
  expiresAt: number;
  shops: NearbyGoogleShop[];
}

interface TextSearchCacheEntry {
  expiresAt: number;
  results: PlaceSearchCandidate[];
}

const nearbyCache = new Map<string, NearbyCacheEntry>();
const inFlightNearby = new Map<string, Promise<NearbyGoogleShop[]>>();
const textSearchCache = new Map<string, TextSearchCacheEntry>();

export function isGmpQuotaError(err: unknown): boolean {
  if (!err) return false;
  const errObj = err as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
    name?: unknown;
  };
  const statusStr = String(errObj.status ?? '').toUpperCase();
  const codeVal = errObj.code;
  const msg = String(errObj.message ?? err).toUpperCase();

  return (
    codeVal === 429 ||
    statusStr === 'RESOURCE_EXHAUSTED' ||
    statusStr === 'OVER_QUERY_LIMIT' ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OVERQUOTAMAPERROR') ||
    msg.includes('QUOTAEXCEEDEDERROR') ||
    msg.includes('QUOTA')
  );
}

export function notifyGmpQuotaIfNeeded(err: unknown): boolean {
  if (isGmpQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

export function getGoogleShopCategoryLabel(
  category: GoogleShopCategory,
  lang: Language
): string {
  switch (category) {
    case 'grocery_store':
      return lang === 'kn' ? 'ದಿನಸಿ ಅಂಗಡಿ' : 'Grocery Store';
    case 'convenience_store':
      return lang === 'kn' ? 'ಕನ್ವೀನಿಯನ್ಸ್ ಅಂಗಡಿ' : 'Convenience Store';
    case 'supermarket':
      return lang === 'kn' ? 'ಸೂಪರ್‌ಮಾರ್ಕೆಟ್' : 'Supermarket';
  }
}

export function filterNearbyGoogleShops(
  shops: NearbyGoogleShop[],
  filter: NearbyShopFilter
): NearbyGoogleShop[] {
  if (filter === 'supermarket') {
    return shops.filter((s) => s.category === 'supermarket');
  }
  if (filter === 'kirana') {
    return shops.filter((s) => KIRANA_GOOGLE_TYPES.has(s.category));
  }
  return shops;
}

function normalizeName(value: string | null | undefined): string {
  if (!value) return '';
  return value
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

function sanitizeGoogleMapsUri(uri: string | null | undefined): string | null {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (
    trimmed.startsWith('https://maps.google.com/') ||
    trimmed.startsWith('https://www.google.com/maps') ||
    trimmed.startsWith('https://maps.app.goo.gl/')
  ) {
    return trimmed;
  }
  return null;
}

function resolvePlaceCategory(
  place: google.maps.places.Place
): GoogleShopCategory | null {
  const primary = (place.primaryType ?? '').toLowerCase();
  if (ALLOWED_GOOGLE_SHOP_TYPES.has(primary)) {
    return primary as GoogleShopCategory;
  }
  const types = Array.isArray(place.types) ? place.types : [];
  for (const t of types) {
    const lower = String(t).toLowerCase();
    if (ALLOWED_GOOGLE_SHOP_TYPES.has(lower)) {
      return lower as GoogleShopCategory;
    }
  }
  return null;
}

function parseGooglePlacesToShops(
  places: google.maps.places.Place[],
  centerLat: number,
  centerLng: number,
  maxRadiusKm: number
): NearbyGoogleShop[] {
  const seenIds = new Set<string>();
  const results: NearbyGoogleShop[] = [];

  for (const place of places) {
    const id = typeof place.id === 'string' ? place.id.trim() : '';
    const loc = place.location;
    if (!id || !loc || seenIds.has(id)) continue;

    const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
    const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const category = resolvePlaceCategory(place);
    if (!category) continue;

    const distanceKm = computeDistanceKm(centerLat, centerLng, lat, lng);
    if (distanceKm > maxRadiusKm + 0.25) continue;

    const displayName =
      typeof place.displayName === 'string' ? place.displayName.trim() : '';
    if (!displayName) continue;

    const normName = normalizeName(displayName);

    // Avoid duplicating any of the 4 registered KiranaSetu shops at the same storefront
    const overlapsRegistered = STORES.some((reg) => {
      const distMeters = haversineMeters(lat, lng, reg.lat, reg.lng);
      if (distMeters <= 15) return true;
      if (distMeters <= 55 && normName) {
        return (
          normName === normalizeName(reg.nameEn) ||
          normName === normalizeName(reg.nameKn)
        );
      }
      return false;
    });
    if (overlapsRegistered) continue;

    // Deduplicate near-identical entries from the same coordinates
    const isDuplicate = results.some((existing) => {
      const distMeters = haversineMeters(lat, lng, existing.lat, existing.lng);
      if (distMeters <= 18) return true;
      if (distMeters <= 45 && normName && normName === normalizeName(existing.name)) {
        return true;
      }
      return false;
    });
    if (isDuplicate) continue;

    seenIds.add(id);

    const primaryTypeDisplayName =
      typeof place.primaryTypeDisplayName === 'string' &&
      place.primaryTypeDisplayName.trim()
        ? place.primaryTypeDisplayName.trim()
        : null;

    const formattedAddress =
      typeof place.formattedAddress === 'string' && place.formattedAddress.trim()
        ? place.formattedAddress.trim()
        : null;

    const rating =
      typeof place.rating === 'number' && Number.isFinite(place.rating)
        ? Number(place.rating.toFixed(1))
        : null;

    const userRatingCount =
      typeof place.userRatingCount === 'number' &&
      Number.isFinite(place.userRatingCount)
        ? place.userRatingCount
        : null;

    results.push({
      id,
      name: displayName,
      category,
      primaryTypeDisplayName,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      distanceKm,
      formattedAddress,
      rating,
      userRatingCount,
      googleMapsURI: sanitizeGoogleMapsUri(place.googleMapsURI),
    });
  }

  return results
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, MAX_RETURNED_SHOPS);
}

export interface SearchNearbyGoogleShopsParams {
  placesLib: google.maps.PlacesLibrary;
  lat: number;
  lng: number;
  radiusKm?: number;
  forceRefresh?: boolean;
}

/**
 * Discovers nearby grocery stores, supermarkets, and convenience stores using
 * Places API (New) `Place.searchNearby`, with spatial caching and in-flight deduplication.
 */
export async function searchNearbyGoogleShops({
  placesLib,
  lat,
  lng,
  radiusKm = 3,
  forceRefresh = false,
}: SearchNearbyGoogleShopsParams): Promise<NearbyGoogleShop[]> {
  const safeRadiusKm = Math.max(0.5, Math.min(5, radiusKm));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return [];
  }

  const radiusMeters = Math.round(safeRadiusKm * 1000);
  // Quantize to ~110 m grid so tiny GPS drift hits the cache instead of burning quota
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${radiusMeters}`;

  if (!forceRefresh) {
    const cached = nearbyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.shops
        .map((s) => ({
          ...s,
          distanceKm: computeDistanceKm(lat, lng, s.lat, s.lng),
        }))
        .filter((s) => s.distanceKm <= safeRadiusKm + 0.25)
        .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    const pending = inFlightNearby.get(cacheKey);
    if (pending) {
      return pending;
    }
  }

  const requestPromise = (async () => {
    try {
      const { Place, SearchNearbyRankPreference } = placesLib;
      const response = await Place.searchNearby({
        fields: [
          'id',
          'displayName',
          'location',
          'formattedAddress',
          'primaryType',
          'primaryTypeDisplayName',
          'types',
          'rating',
          'userRatingCount',
          'googleMapsURI',
        ],
        locationRestriction: {
          center: { lat, lng },
          radius: radiusMeters,
        },
        includedPrimaryTypes: INCLUDED_PRIMARY_TYPES,
        maxResultCount: MAX_RETURNED_SHOPS,
        rankPreference: SearchNearbyRankPreference.DISTANCE,
      });

      const rawPlaces = Array.isArray(response?.places) ? response.places : [];
      const parsed = parseGooglePlacesToShops(
        rawPlaces,
        lat,
        lng,
        safeRadiusKm
      );

      if (nearbyCache.size >= MAX_CACHE_ENTRIES) {
        nearbyCache.clear();
      }
      nearbyCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        shops: parsed,
      });

      return parsed;
    } catch (err) {
      notifyGmpQuotaIfNeeded(err);
      throw err;
    }
  })();

  inFlightNearby.set(cacheKey, requestPromise);
  requestPromise.finally(() => {
    if (inFlightNearby.get(cacheKey) === requestPromise) {
      inFlightNearby.delete(cacheKey);
    }
  });

  return requestPromise;
}

function extractAddressFieldsFromGooglePlace(
  place: google.maps.places.Place
): AddressFormFields {
  const components = Array.isArray(place.addressComponents)
    ? place.addressComponents
    : [];

  const getComp = (...wantedTypes: string[]): string => {
    for (const wanted of wantedTypes) {
      const match = components.find((c) => c.types?.includes(wanted));
      if (match?.longText) return match.longText.trim();
    }
    return '';
  };

  const displayName =
    typeof place.displayName === 'string' ? place.displayName.trim() : '';
  const houseNumber = getComp('street_number', 'premise', 'subpremise');
  const streetName = getComp('route');
  const area =
    getComp(
      'sublocality_level_1',
      'sublocality_level_2',
      'sublocality',
      'neighborhood'
    ) || displayName;
  const city = getComp(
    'locality',
    'administrative_area_level_3',
    'administrative_area_level_2'
  );
  const pincode = getComp('postal_code').replace(/\D/g, '').slice(0, 6);
  const landmark =
    displayName &&
    displayName.toLowerCase() !== area.toLowerCase() &&
    displayName.toLowerCase() !== city.toLowerCase()
      ? displayName
      : '';

  return {
    houseNumber,
    streetName,
    area,
    landmark,
    city,
    pincode,
  };
}

/**
 * Manual place/area search powered by Places API (New) `Place.searchByText`,
 * triggered strictly on explicit user submit (1 request per search, cached in memory).
 * Docs: https://developers.google.com/maps/documentation/javascript/place-search?utm_campaign=gmp_mcp_codeassist_v1_aistudio
 */
export async function searchGooglePlacesText(
  placesLib: google.maps.PlacesLibrary,
  query: string,
  biasCenter?: { lat: number; lng: number } | null
): Promise<PlaceSearchCandidate[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const cacheKey = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const cached = textSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results;
  }

  try {
    const { Place } = placesLib;
    const center =
      biasCenter &&
      Number.isFinite(biasCenter.lat) &&
      Number.isFinite(biasCenter.lng)
        ? biasCenter
        : DEFAULT_BIAS_CENTER;

    const response = await Place.searchByText({
      textQuery: trimmed,
      fields: [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'addressComponents',
      ],
      locationBias: {
        center,
        radius: 50000,
      },
      region: 'IN',
      maxResultCount: 6,
    });

    const rawPlaces = Array.isArray(response?.places) ? response.places : [];
    const seen = new Set<string>();
    const candidates: PlaceSearchCandidate[] = [];

    for (const place of rawPlaces) {
      const loc = place.location;
      if (!loc) continue;
      const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const displayName =
        typeof place.formattedAddress === 'string' && place.formattedAddress.trim()
          ? place.formattedAddress.trim()
          : typeof place.displayName === 'string'
            ? place.displayName.trim()
            : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      const shortTitle =
        typeof place.displayName === 'string' && place.displayName.trim()
          ? place.displayName.trim()
          : displayName.split(',')[0].trim();

      const subtitle =
        displayName.toLowerCase() === shortTitle.toLowerCase()
          ? ''
          : displayName;

      candidates.push({
        displayName,
        shortTitle,
        subtitle,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        fields: extractAddressFieldsFromGooglePlace(place),
        matchType: 'exact',
      });
    }

    if (textSearchCache.size >= MAX_CACHE_ENTRIES) {
      textSearchCache.clear();
    }
    textSearchCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      results: candidates,
    });

    return candidates;
  } catch (err) {
    notifyGmpQuotaIfNeeded(err);
    throw err;
  }
}

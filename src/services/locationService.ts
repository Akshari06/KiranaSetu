import { AddressFormFields, Language, UserLocation } from '../types';

export type GeolocationErrorCode =
  | 'permission-denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported';

export interface GeolocationResult {
  ok: true;
  location: UserLocation;
  accuracyMeters?: number;
}

export interface GeolocationFailure {
  ok: false;
  code: GeolocationErrorCode;
  message: string;
}

export interface ReverseGeocodeResult {
  fields: AddressFormFields;
  displayName: string;
}

export interface PlaceSearchCandidate {
  displayName: string;
  shortTitle: string;
  subtitle: string;
  lat: number;
  lng: number;
  fields: AddressFormFields;
  matchType?: 'exact' | 'normalized' | 'broader_area';
}

interface NominatimAddressRaw {
  house_number?: string;
  house_name?: string;
  building?: string;
  flat?: string;
  road?: string;
  pedestrian?: string;
  residential?: string;
  footway?: string;
  street?: string;
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  city_district?: string;
  hamlet?: string;
  village?: string;
  amenity?: string;
  shop?: string;
  tourism?: string;
  leisure?: string;
  historic?: string;
  city?: string;
  town?: string;
  municipality?: string;
  county?: string;
  state_district?: string;
  state?: string;
  postcode?: string;
}

interface NominatimResponseRaw {
  display_name?: string;
  lat?: string;
  lon?: string;
  name?: string;
  addresstype?: string;
  type?: string;
  address?: NominatimAddressRaw;
  matchType?: 'exact' | 'normalized' | 'broader_area';
}

export const EMPTY_ADDRESS_FIELDS: AddressFormFields = {
  houseNumber: '',
  streetName: '',
  area: '',
  landmark: '',
  city: '',
  pincode: '',
};

const AREA_LIKE_TYPES = new Set([
  'suburb',
  'neighbourhood',
  'quarter',
  'city_district',
  'locality',
  'village',
  'hamlet',
  'commercial',
  'residential',
]);

export function parseNominatimAddress(
  raw: NominatimResponseRaw
): AddressFormFields {
  const a = raw.address ?? {};
  const houseNumber = (
    a.house_number ||
    a.flat ||
    a.house_name ||
    a.building ||
    ''
  )
    .trim()
    .slice(0, 80);

  const streetName = (
    a.road ||
    a.street ||
    a.residential ||
    a.pedestrian ||
    a.footway ||
    ''
  )
    .trim()
    .slice(0, 120);

  const city = (
    a.city ||
    a.town ||
    a.municipality ||
    a.state_district ||
    a.county ||
    a.state ||
    ''
  )
    .trim()
    .slice(0, 80);

  const rawName = (raw.name || '').trim();
  const featureType = (raw.addresstype || raw.type || '').toLowerCase();

  let area = (
    a.neighbourhood ||
    a.suburb ||
    a.quarter ||
    a.city_district ||
    a.village ||
    a.hamlet ||
    ''
  )
    .trim()
    .slice(0, 120);

  if (
    !area &&
    rawName &&
    rawName.toLowerCase() !== city.toLowerCase() &&
    rawName.toLowerCase() !== streetName.toLowerCase() &&
    AREA_LIKE_TYPES.has(featureType)
  ) {
    area = rawName.slice(0, 120);
  }

  const landmark = (
    a.amenity ||
    a.shop ||
    a.tourism ||
    a.leisure ||
    a.historic ||
    (rawName &&
    rawName.toLowerCase() !== streetName.toLowerCase() &&
    rawName.toLowerCase() !== area.toLowerCase() &&
    rawName.toLowerCase() !== city.toLowerCase()
      ? rawName
      : '')
  )
    .trim()
    .slice(0, 120);

  const pincode = (a.postcode || '').trim().slice(0, 12);

  return {
    houseNumber,
    streetName,
    area,
    landmark,
    city,
    pincode,
  };
}

export function formatStructuredAddress(fields: AddressFormFields): string {
  const parts: string[] = [];
  const pushUnique = (val?: string) => {
    const clean = (val ?? '').trim();
    if (!clean) return;
    if (!parts.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      parts.push(clean);
    }
  };

  pushUnique(fields.houseNumber);
  pushUnique(fields.streetName);
  pushUnique(fields.area);
  if (fields.landmark.trim()) {
    pushUnique(`Near ${fields.landmark.trim()}`);
  }
  pushUnique(fields.city);

  const base = parts.join(', ');
  const pin = fields.pincode.trim();
  const full = pin ? (base ? `${base} - ${pin}` : pin) : base;
  return full.slice(0, 240);
}

/**
 * Single centralized browser GPS location detector used across the entire app.
 */
export function detectCurrentGpsPosition(
  lang: Language
): Promise<GeolocationResult | GeolocationFailure> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({
        ok: false,
        code: 'unsupported',
        message:
          lang === 'kn'
            ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ GPS ಸ್ಥಳ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಕ್ಷೆಯಲ್ಲಿ ಪಿನ್ ಇರಿಸಿ ಅಥವಾ ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
            : 'GPS location is not supported on this browser. Please move the map pin or enter your address manually.',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          location: {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          },
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({
            ok: false,
            code: 'permission-denied',
            message:
              lang === 'kn'
                ? 'ಸ್ಥಳ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ನೀವು ನಕ್ಷೆಯಲ್ಲಿ ಪಿನ್ ಎಳೆದು ಅಥವಾ ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ ಮುಂದುವರಿಯಬಹುದು.'
                : 'Location permission was denied. You can drag the map pin or enter your address manually below.',
          });
        } else if (err.code === err.TIMEOUT) {
          resolve({
            ok: false,
            code: 'timeout',
            message:
              lang === 'kn'
                ? 'GPS ಸ್ಥಳ ಪಡೆಯಲು ಸಮಯ ಮೀರಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
                : 'Location detection timed out. Try again or enter your address manually.',
          });
        } else {
          resolve({
            ok: false,
            code: 'unavailable',
            message:
              lang === 'kn'
                ? 'GPS ಸಿಗ್ನಲ್ ಲಭ್ಯವಿಲ್ಲ. ನಕ್ಷೆಯಲ್ಲಿ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ವಿಳಾಸವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ.'
                : 'GPS is currently unavailable. Drop the pin on the map or enter your address manually.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 30000,
      }
    );
  });
}

async function safeReadJson<T>(res: Response): Promise<T | null> {
  const text = (await res.text()).trim();
  if (!text || (!text.startsWith('{') && !text.startsWith('['))) {
    return null;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Reverse geocodes coordinates using free OpenStreetMap Nominatim
 * (via local /api/geocode/reverse proxy with compliant User-Agent, falling back gracefully).
 */
export async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ReverseGeocodeResult> {
  const params = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
  });

  let raw: NominatimResponseRaw | null = null;
  try {
    const res = await fetch(`/api/geocode/reverse?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      raw = await safeReadJson<NominatimResponseRaw>(res);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    // Fall through to direct Nominatim fallback below
  }

  if (!raw) {
    const directUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(6)
    )}&lon=${encodeURIComponent(lng.toFixed(6))}&addressdetails=1&zoom=18`;
    const fallbackRes = await fetch(directUrl, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!fallbackRes.ok) {
      throw new Error('Reverse geocoding failed');
    }
    raw = await safeReadJson<NominatimResponseRaw>(fallbackRes);
    if (!raw) {
      throw new Error('Reverse geocoding returned an invalid response');
    }
  }

  const fields = parseNominatimAddress(raw);
  const displayName =
    (raw.display_name || '').trim() || formatStructuredAddress(fields);

  return { fields, displayName };
}

const placeSearchCache = new Map<
  string,
  { expiresAt: number; results: PlaceSearchCandidate[] }
>();

function splitDisplayName(
  displayName: string,
  preferredName?: string
): { shortTitle: string; subtitle: string } {
  const parts = displayName
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const first = (preferredName || '').trim() || parts[0] || displayName;
  const rest =
    parts.length > 1
      ? (parts[0].toLowerCase() === first.toLowerCase()
          ? parts.slice(1)
          : parts
        ).join(', ')
      : '';
  return { shortTitle: first, subtitle: rest };
}

/**
 * Searches free OpenStreetMap Nominatim places via /api/geocode/search (explicit submit only),
 * automatically falling back to direct Nominatim search if the local API returns non-JSON/HTML.
 */
export async function searchNominatimPlaces(
  query: string,
  signal?: AbortSignal
): Promise<PlaceSearchCandidate[]> {
  const clean = query
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '')
    .trim();
  if (clean.length < 2) return [];

  const cacheKey = clean.toLowerCase();
  const cached = placeSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results;
  }

  let items: NominatimResponseRaw[] | null = null;
  let serverErrorMessage: string | null = null;

  try {
    const res = await fetch(
      `/api/geocode/search?q=${encodeURIComponent(clean)}`,
      {
        headers: { Accept: 'application/json' },
        signal,
      }
    );

    const parsed = await safeReadJson<NominatimResponseRaw[] | { error?: unknown }>(res);
    if (res.ok && Array.isArray(parsed)) {
      items = parsed;
    } else if (
      parsed &&
      !Array.isArray(parsed) &&
      typeof parsed.error === 'string' &&
      parsed.error.trim()
    ) {
      serverErrorMessage = parsed.error.trim();
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    // Fall through to direct OpenStreetMap Nominatim fallback
  }

  // Fallback directly to public OpenStreetMap Nominatim if proxy returned HTML/non-JSON or failed
  if (!items) {
    const splitCompound = clean
      .replace(/\bbazaar\b/gi, 'Bazar')
      .replace(
        /\b([a-z]{3,})(puram|pura|nagara|nagar|pete|halli|koppa|kere|layout|colony|extension)\b/gi,
        '$1 $2'
      );
    const deAspirated = splitCompound
      .replace(/bh/gi, 'b')
      .replace(/dh/gi, 'd')
      .replace(/gh/gi, 'g');
    const directQueries = Array.from(
      new Set(
        [
          clean,
          splitCompound,
          deAspirated,
          /karnataka|india/i.test(clean) ? '' : `${clean}, Karnataka, India`,
        ].filter(Boolean)
      )
    );

    for (const term of directQueries) {
      try {
        const directUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
          term
        )}&addressdetails=1&dedupe=1&limit=8&countrycodes=in`;
        const directRes = await fetch(directUrl, {
          headers: { Accept: 'application/json' },
          signal,
        });
        if (!directRes.ok) continue;
        const directParsed = await safeReadJson<NominatimResponseRaw[]>(directRes);
        if (Array.isArray(directParsed) && directParsed.length > 0) {
          items = directParsed;
          break;
        }
        if (Array.isArray(directParsed)) {
          items = [];
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
      }
    }
  }

  if (!items) {
    throw new Error(
      serverErrorMessage ||
        'Location search is temporarily busy. Please try again in a moment.'
    );
  }

  const results = items
    .map((item): PlaceSearchCandidate | null => {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      const displayName = String(item.display_name ?? '').trim();
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !displayName) {
        return null;
      }
      const { shortTitle, subtitle } = splitDisplayName(displayName, item.name);
      const parsedFields = parseNominatimAddress(item);
      // Ensure area is populated from the matched place title when Nominatim omits a suburb tag
      if (
        !parsedFields.area &&
        shortTitle &&
        shortTitle.toLowerCase() !== parsedFields.city.toLowerCase() &&
        shortTitle.toLowerCase() !== parsedFields.streetName.toLowerCase()
      ) {
        parsedFields.area = shortTitle.slice(0, 120);
      }
      return {
        displayName,
        shortTitle,
        subtitle,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        fields: parsedFields,
        matchType: item.matchType,
      };
    })
    .filter((x): x is PlaceSearchCandidate => Boolean(x));

  if (placeSearchCache.size > 60) {
    placeSearchCache.clear();
  }
  placeSearchCache.set(cacheKey, {
    expiresAt: Date.now() + 5 * 60 * 1000,
    results,
  });

  return results;
}

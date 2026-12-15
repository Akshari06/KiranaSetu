export interface ParsedAddress {
  houseNumber: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pinCode: string;
  formattedAddress: string;
  lat: number;
  lng: number;
}

export interface ShopCoordinateRecord {
  id?: string;
  name?: string;
  shopName?: string;
  address?: string;
  lat?: number;
  lng?: number;
  latitude?: number;
  longitude?: number;
  location?: { lat?: number; lng?: number };
}

export interface DuplicateShopCheckResult {
  isDuplicate: boolean;
  reason?: string;
  conflictingShop?: ShopCoordinateRecord;
}

export function getShopLatLng(shop: ShopCoordinateRecord): { lat: number; lng: number } | null {
  const lat = shop.lat ?? shop.latitude ?? shop.location?.lat;
  const lng = shop.lng ?? shop.longitude ?? shop.location?.lng;
  if (typeof lat === "number" && typeof lng === "number" && !Number.isNaN(lat) && !Number.isNaN(lng)) {
    return { lat, lng };
  }
  return null;
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function detectCurrentBrowserLocation(): Promise<{
  coords: { lat: number; lng: number };
  permissionDenied: boolean;
  errorMessage?: string;
}> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({
        coords: { lat: 13.9299, lng: 75.5681 },
        permissionDenied: false,
        errorMessage: "Geolocation is not supported by this browser. Please search or place the pin manually.",
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          coords: {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          },
          permissionDenied: false,
        });
      },
      (err) => {
        resolve({
          coords: { lat: 13.9299, lng: 75.5681 },
          permissionDenied: err.code === err.PERMISSION_DENIED,
          errorMessage:
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Search your address or move the map pin manually."
              : "Could not detect current location automatically. Please select your location on the map.",
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

export function parseGeocoderResult(
  result: google.maps.GeocoderResult,
  fallbackCoords: { lat: number; lng: number }
): ParsedAddress {
  const components = result.address_components || [];
  const findComp = (types: string[]) =>
    components.find((c) => types.some((t) => c.types.includes(t)))?.long_name || "";

  const premise = findComp(["premise", "subpremise"]);
  const streetNumber = findComp(["street_number"]);
  const houseNumber = [premise, streetNumber].filter(Boolean).join(", ");
  const street = findComp(["route"]);
  const area = findComp([
    "sublocality_level_1",
    "sublocality",
    "neighborhood",
    "sublocality_level_2",
  ]);
  const city = findComp(["locality", "administrative_area_level_2"]);
  const state = findComp(["administrative_area_level_1"]);
  const pinCode = findComp(["postal_code"]);

  const loc = result.geometry?.location;
  const lat = loc ? loc.lat() : fallbackCoords.lat;
  const lng = loc ? loc.lng() : fallbackCoords.lng;

  return {
    houseNumber,
    street,
    area,
    city,
    state,
    pinCode,
    formattedAddress: result.formatted_address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    lat,
    lng,
  };
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number
): Promise<ParsedAddress> {
  const fallback: ParsedAddress = {
    houseNumber: "",
    street: "",
    area: "",
    city: "",
    state: "",
    pinCode: "",
    formattedAddress: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    lat,
    lng,
  };

  if (typeof google === "undefined" || !google.maps?.Geocoder) {
    return fallback;
  }

  return new Promise((resolve) => {
    const geocoder = new google.maps.Geocoder();
    geocoder.geocode({ location: { lat, lng } }, (results, status) => {
      if (status === "OK" && results && results[0]) {
        resolve(parseGeocoderResult(results[0], { lat, lng }));
      } else {
        resolve(fallback);
      }
    });
  });
}

export function checkDuplicateShopRegistration(params: {
  shopName: string;
  lat: number;
  lng: number;
  existingShops: ShopCoordinateRecord[];
  minDistanceMeters?: number;
}): DuplicateShopCheckResult {
  const thresholdMeters = params.minDistanceMeters ?? 35;
  const normalizedTargetName = params.shopName.trim().toLowerCase();

  for (const shop of params.existingShops) {
    const coords = getShopLatLng(shop);
    if (!coords) continue;

    const distanceKm = calculateDistanceKm(params.lat, params.lng, coords.lat, coords.lng);
    const distanceMeters = distanceKm * 1000;
    const existingName = (shop.shopName || shop.name || "").trim().toLowerCase();

    if (distanceMeters <= thresholdMeters) {
      return {
        isDuplicate: true,
        reason: `Another shop (${shop.shopName || shop.name || "Registered Shop"}) is already registered within ${Math.round(distanceMeters)}m of this exact spot.`,
        conflictingShop: shop,
      };
    }

    if (
      normalizedTargetName.length > 2 &&
      existingName === normalizedTargetName &&
      distanceMeters <= 250
    ) {
      return {
        isDuplicate: true,
        reason: `A shop named "${shop.shopName || shop.name}" is already registered nearby (${distanceKm} km away).`,
        conflictingShop: shop,
      };
    }
  }

  return { isDuplicate: false };
}

export function validateMandatoryCustomerAddress(
  address: Partial<ParsedAddress> | null | undefined
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!address) {
    return { valid: false, errors: ["Address is mandatory to create a customer account."] };
  }

  const formatted = (address.formattedAddress || "").trim();
  if (!formatted || formatted.length < 8) {
    errors.push("Please enter or select a complete delivery address.");
  }

  if (
    typeof address.lat !== "number" ||
    typeof address.lng !== "number" ||
    Number.isNaN(address.lat) ||
    Number.isNaN(address.lng)
  ) {
    errors.push("Please select your exact location on the map or from autocomplete.");
  }

  if (!(address.city || "").trim()) {
    errors.push("City is required.");
  }

  if (!(address.pinCode || "").trim()) {
    errors.push("PIN code is required.");
  }

  return { valid: errors.length === 0, errors };
}

export type StoreId =
  | 'malgudi-angadi'
  | 'akki-bele-house'
  | 'sakkare-spice'
  | 'chitha-express';

export type FulfilmentMode = 'self-pickup' | 'shop-delivery';

export interface StoreInfo {
  id: StoreId;
  nameEn: string;
  nameKn: string;
  monogram: string;
  areaEn: string;
  areaKn: string;
  addressEn: string;
  addressKn: string;
  specialtyEn: string;
  specialtyKn: string;
  distanceKm: number;
  lat: number;
  lng: number;
  /** Default maximum shop delivery radius in km (overridable by the shop owner in Firestore) */
  defaultDeliveryRadiusKm: number;
  rating: number;
  washHex: string;
  accentHex: string;
  borderHex: string;
  badgeBgHex: string;
  discountAmount: number;
  discountThreshold: number;
  discountLabelEn: string;
  discountLabelKn: string;
  /** Minimum basket order value in INR */
  minBasketOrder: number;
  fulfilmentModes: FulfilmentMode[];
  prepTimeEn: string;
  prepTimeKn: string;
  /** Default daily opening time in 24h HH:MM format */
  defaultOpeningTime: string;
  /** Default daily closing time in 24h HH:MM format */
  defaultClosingTime: string;
  ownerName: string;
}

export const STORES: StoreInfo[] = [
  {
    id: 'malgudi-angadi',
    nameEn: 'Malgudi Angadi',
    nameKn: 'ಮಾಲ್ಗುಡಿ ಅಂಗಡಿ',
    monogram: 'MA',
    areaEn: 'Gandhi Bazaar',
    areaKn: 'ಗಾಂಧಿ ಬಜಾರ್',
    addressEn: '14 Main Road, Gandhi Bazaar, Shivamogga',
    addressKn: '14 ಮುಖ್ಯ ರಸ್ತೆ, ಗಾಂಧಿ ಬಜಾರ್, ಶಿವಮೊಗ್ಗ',
    specialtyEn: 'Heritage Staples & Pooja',
    specialtyKn: 'ಸಾಂಪ್ರದಾಯಿಕ ದಿನಸಿ ಮತ್ತು ಪೂಜಾ ಸಾಮಗ್ರಿ',
    distanceKm: 0.5,
    lat: 13.9248,
    lng: 75.5681,
    defaultDeliveryRadiusKm: 3,
    rating: 4.8,
    washHex: '#EAF5EE',
    accentHex: '#236B48',
    borderHex: '#CEE6D7',
    badgeBgHex: '#DCF0E3',
    discountAmount: 35,
    discountThreshold: 500,
    discountLabelEn: '₹35 Off above ₹500',
    discountLabelKn: '₹500 ಮೇಲ್ಪಟ್ಟ ಖರೀದಿಗೆ ₹35 ರಿಯಾಯಿತಿ',
    minBasketOrder: 150,
    fulfilmentModes: ['self-pickup', 'shop-delivery'],
    prepTimeEn: 'Ready in 12 mins',
    prepTimeKn: '12 ನಿಮಿಷಗಳಲ್ಲಿ ಸಿದ್ಧ',
    defaultOpeningTime: '07:00',
    defaultClosingTime: '21:30',
    ownerName: 'Raghavendra Rao',
  },
  {
    id: 'akki-bele-house',
    nameEn: 'Akki & Bele House',
    nameKn: 'ಅಕ್ಕಿ & ಬೇಳೆ ಹೌಸ್',
    monogram: 'AB',
    areaEn: 'Kuvempunagar',
    areaKn: 'ಕುವೆಂಪುನಗರ',
    addressEn: '3rd Cross, Kuvempunagar, Shivamogga',
    addressKn: '3ನೇ ಕ್ರಾಸ್, ಕುವೆಂಪುನಗರ, ಶಿವಮೊಗ್ಗ',
    specialtyEn: 'Rice, Millets, Rava & Pulses',
    specialtyKn: 'ಅಕ್ಕಿ, ಸಿರಿಧಾನ್ಯ, ರವೆ ಮತ್ತು ಬೇಳೆಕಾಳು',
    distanceKm: 0.8,
    lat: 13.9389,
    lng: 75.5539,
    defaultDeliveryRadiusKm: 3.5,
    rating: 4.7,
    washHex: '#FEF5E2',
    accentHex: '#B27412',
    borderHex: '#F3DFB3',
    badgeBgHex: '#FCEBC6',
    discountAmount: 50,
    discountThreshold: 750,
    discountLabelEn: '₹50 Off above ₹750',
    discountLabelKn: '₹750 ಮೇಲ್ಪಟ್ಟ ಖರೀದಿಗೆ ₹50 ರಿಯಾಯಿತಿ',
    minBasketOrder: 200,
    fulfilmentModes: ['self-pickup', 'shop-delivery'],
    prepTimeEn: 'Ready in 15 mins',
    prepTimeKn: '15 ನಿಮಿಷಗಳಲ್ಲಿ ಸಿದ್ಧ',
    defaultOpeningTime: '06:30',
    defaultClosingTime: '21:00',
    ownerName: 'Suresh Gowda',
  },
  {
    id: 'sakkare-spice',
    nameEn: 'Sakkare & Spice',
    nameKn: 'ಸಕ್ಕರೆ & ಸ್ಪೈಸ್',
    monogram: 'SS',
    areaEn: 'Durgigudi Cross',
    areaKn: 'ದುರ್ಗಿಗುಡಿ ಕ್ರಾಸ್',
    addressEn: 'Opposite Park Circle, Durgigudi Cross',
    addressKn: 'ಪಾರ್ಕ್ ಸರ್ಕಲ್ ಎದುರು, ದುರ್ಗಿಗುಡಿ ಕ್ರಾಸ್',
    specialtyEn: 'Whole Spices, Jaggery & Seeds',
    specialtyKn: 'ಮಸಾಲೆ ಪದಾರ್ಥಗಳು, ಬೆಲ್ಲ ಮತ್ತು ಬೀಜಗಳು',
    distanceKm: 1.1,
    lat: 13.9316,
    lng: 75.5634,
    defaultDeliveryRadiusKm: 2.5,
    rating: 4.9,
    washHex: '#FDF0EB',
    accentHex: '#B84A27',
    borderHex: '#F3D4C8',
    badgeBgHex: '#FBE2D8',
    discountAmount: 35,
    discountThreshold: 500,
    discountLabelEn: '₹35 Off above ₹500',
    discountLabelKn: '₹500 ಮೇಲ್ಪಟ್ಟ ಖರೀದಿಗೆ ₹35 ರಿಯಾಯಿತಿ',
    minBasketOrder: 120,
    fulfilmentModes: ['self-pickup', 'shop-delivery'],
    prepTimeEn: 'Ready in 15 mins',
    prepTimeKn: '15 ನಿಮಿಷಗಳಲ್ಲಿ ಸಿದ್ಧ',
    defaultOpeningTime: '08:00',
    defaultClosingTime: '21:30',
    ownerName: 'Meenakshi Shenoy',
  },
  {
    id: 'chitha-express',
    nameEn: 'Chitha Express',
    nameKn: 'ಚೀಟಿ ಎಕ್ಸ್‌ಪ್ರೆಸ್',
    monogram: 'CE',
    areaEn: 'Tilak Nagar',
    areaKn: 'ತಿಲಕ್ ನಗರ',
    addressEn: '8th Main, Tilak Nagar Market, Shivamogga',
    addressKn: '8ನೇ ಮೇನ್, ತಿಲಕ್ ನಗರ ಮಾರುಕಟ್ಟೆ, ಶಿವಮೊಗ್ಗ',
    specialtyEn: 'Quick List Packing & Fulfilment',
    specialtyKn: 'ತ್ವರಿತ ಚೀಟಿ ಪ್ಯಾಕಿಂಗ್ ಮತ್ತು ವಿತರಣೆ',
    distanceKm: 1.4,
    lat: 13.9347,
    lng: 75.5738,
    defaultDeliveryRadiusKm: 4,
    rating: 4.6,
    washHex: '#EEF3FC',
    accentHex: '#375CA8',
    borderHex: '#CFDDF6',
    badgeBgHex: '#DFEAF9',
    discountAmount: 25,
    discountThreshold: 400,
    discountLabelEn: '₹25 Off above ₹400',
    discountLabelKn: '₹400 ಮೇಲ್ಪಟ್ಟ ಖರೀದಿಗೆ ₹25 ರಿಯಾಯಿತಿ',
    minBasketOrder: 100,
    fulfilmentModes: ['self-pickup', 'shop-delivery'],
    prepTimeEn: 'Ready in 10 mins',
    prepTimeKn: '10 ನಿಮಿಷಗಳಲ್ಲಿ ಸಿದ್ಧ',
    defaultOpeningTime: '07:30',
    defaultClosingTime: '22:00',
    ownerName: 'Prakash Kulkarni',
  },
];

export const STORE_MAP: Record<StoreId, StoreInfo> = STORES.reduce(
  (acc, store) => {
    acc[store.id] = store;
    return acc;
  },
  {} as Record<StoreId, StoreInfo>
);

export const FULFILMENT_OPTIONS: {
  id: FulfilmentMode;
  labelEn: string;
  labelKn: string;
  descEn: string;
  descKn: string;
  fee: number;
}[] = [
  {
    id: 'self-pickup',
    labelEn: 'Self Pickup',
    labelKn: 'ಸ್ವಯಂ ಪಿಕಪ್',
    descEn: 'Packed & waiting at the counter',
    descKn: 'ಕೌಂಟರ್‌ನಲ್ಲಿ ಪ್ಯಾಕ್ ಆಗಿ ಸಿದ್ಧವಿರುತ್ತದೆ',
    fee: 0,
  },
  {
    id: 'shop-delivery',
    labelEn: 'Shop Delivery',
    labelKn: 'ಅಂಗಡಿ ವಿತರಣೆ',
    descEn: 'Delivered directly by the store helper',
    descKn: 'ಅಂಗಡಿ ಸಹಾಯಕರಿಂದ ನೇರವಾಗಿ ಮನೆಗೆ ತಲುಪಿಸಲಾಗುತ್ತದೆ',
    fee: 15,
  },
];

/** Haversine distance in km between two WGS84 coordinates */
export function computeDistanceKm(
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
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export const MIN_DELIVERY_RADIUS_KM = 0.5;
export const MAX_DELIVERY_RADIUS_KM = 50;

export function clampDeliveryRadiusKm(value: number): number {
  if (!Number.isFinite(value)) return 3;
  const clamped = Math.max(
    MIN_DELIVERY_RADIUS_KM,
    Math.min(MAX_DELIVERY_RADIUS_KM, value)
  );
  return Math.round(clamped * 10) / 10;
}

/**
 * Evaluates whether a customer's confirmed location falls within a shop's delivery radius.
 */
export function isWithinDeliveryRadius(
  distanceKm: number,
  maxDeliveryRadiusKm: number
): boolean {
  return distanceKm <= maxDeliveryRadiusKm;
}

export type DeliveryAvailabilityStatus =
  | 'location-unconfirmed'
  | 'delivery-available'
  | 'outside-delivery-area';

export interface DeliveryAvailabilityResult {
  storeId: StoreId;
  status: DeliveryAvailabilityStatus;
  distanceKm: number | null;
  maxDeliveryRadiusKm: number;
  hasConfirmedLocation: boolean;
  /** true when confirmed & within radius, false when confirmed & outside radius, null when location not yet confirmed */
  isDeliveryAvailable: boolean | null;
}

/**
 * Single centralized Delivery Availability Check using the customer's confirmed
 * latitude/longitude, the shop's latitude/longitude, Haversine distance, and
 * that shop's configured delivery radius (with per-shop default fallback).
 */
export function checkShopDeliveryAvailability(
  store: StoreInfo,
  customerLocation: { lat: number; lng: number } | null,
  configuredDeliveryRadiusKm?: number
): DeliveryAvailabilityResult {
  const maxDeliveryRadiusKm =
    typeof configuredDeliveryRadiusKm === 'number' &&
    Number.isFinite(configuredDeliveryRadiusKm)
      ? clampDeliveryRadiusKm(configuredDeliveryRadiusKm)
      : store.defaultDeliveryRadiusKm;

  if (
    !customerLocation ||
    !Number.isFinite(customerLocation.lat) ||
    !Number.isFinite(customerLocation.lng)
  ) {
    return {
      storeId: store.id,
      status: 'location-unconfirmed',
      distanceKm: null,
      maxDeliveryRadiusKm,
      hasConfirmedLocation: false,
      isDeliveryAvailable: null,
    };
  }

  const distanceKm = computeDistanceKm(
    customerLocation.lat,
    customerLocation.lng,
    store.lat,
    store.lng
  );
  const available = isWithinDeliveryRadius(distanceKm, maxDeliveryRadiusKm);

  return {
    storeId: store.id,
    status: available ? 'delivery-available' : 'outside-delivery-area',
    distanceKm,
    maxDeliveryRadiusKm,
    hasConfirmedLocation: true,
    isDeliveryAvailable: available,
  };
}

/**
 * Sorts registered shops so delivery-eligible nearby shops appear first
 * (ordered by distance), followed by out-of-range shops (also ordered by distance
 * so Self Pickup remains easy to access).
 */
export function sortStoresByEligibility(
  stores: StoreInfo[],
  storeDistances: Record<StoreId, number>,
  storeRadii: Record<StoreId, number>,
  hasConfirmedLocation: boolean
): StoreInfo[] {
  if (!hasConfirmedLocation) return stores;
  return [...stores].sort((a, b) => {
    const aEligible = isWithinDeliveryRadius(
      storeDistances[a.id],
      storeRadii[a.id] ?? a.defaultDeliveryRadiusKm
    );
    const bEligible = isWithinDeliveryRadius(
      storeDistances[b.id],
      storeRadii[b.id] ?? b.defaultDeliveryRadiusKm
    );
    if (aEligible !== bEligible) {
      return aEligible ? -1 : 1;
    }
    return storeDistances[a.id] - storeDistances[b.id];
  });
}

export type StoreSortOption =
  | 'distance'
  | 'delivery-availability'
  | 'min-basket';

/**
 * Sorts neighborhood Kirana stores by Distance, Delivery Availability, or Minimum Basket Order.
 */
export function sortStoresByOption(
  stores: StoreInfo[],
  sortBy: StoreSortOption,
  storeDistances: Record<StoreId, number>,
  storeRadii: Record<StoreId, number>,
  hasConfirmedLocation: boolean
): StoreInfo[] {
  const getDist = (s: StoreInfo) =>
    hasConfirmedLocation
      ? (storeDistances[s.id] ?? s.distanceKm)
      : s.distanceKm;

  if (sortBy === 'distance') {
    return [...stores].sort((a, b) => getDist(a) - getDist(b));
  }

  if (sortBy === 'min-basket') {
    return [...stores].sort((a, b) => {
      if (a.minBasketOrder !== b.minBasketOrder) {
        return a.minBasketOrder - b.minBasketOrder;
      }
      return getDist(a) - getDist(b);
    });
  }

  // 'delivery-availability': delivery-eligible stores first (or largest radius when location unconfirmed), then nearest
  return [...stores].sort((a, b) => {
    const aRadius = storeRadii[a.id] ?? a.defaultDeliveryRadiusKm;
    const bRadius = storeRadii[b.id] ?? b.defaultDeliveryRadiusKm;

    if (hasConfirmedLocation) {
      const aEligible = isWithinDeliveryRadius(getDist(a), aRadius);
      const bEligible = isWithinDeliveryRadius(getDist(b), bRadius);
      if (aEligible !== bEligible) {
        return aEligible ? -1 : 1;
      }
      return getDist(a) - getDist(b);
    }

    if (bRadius !== aRadius) {
      return bRadius - aRadius;
    }
    return getDist(a) - getDist(b);
  });
}


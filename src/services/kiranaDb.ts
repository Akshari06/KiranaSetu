import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  normalizeCategoryName,
  Product,
  ProductCategory,
  PRODUCTS,
} from '../data/products';
import {
  clampDeliveryRadiusKm,
  FulfilmentMode,
  STORE_MAP,
  STORES,
  StoreId,
} from '../data/stores';
import {
  AddressLabel,
  BaseUnit,
  CustomerProfile,
  KiranaOrder,
  KiranaOrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SavedAddress,
  SellingUnit,
  ShopInventoryRecord,
  ShopOwnershipDoc,
  ShopProductCostRecord,
  ShopStatusMode,
  UpiChannel,
  UserAccount,
  UserRole,
} from '../types';
import {
  deriveDefaultUnitConfig,
  formatBaseQty,
  getBaseUnitForSellingUnit,
} from '../utils/unitMath';
import { isValidHHMM } from '../utils/shopHours';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (
    ts &&
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function parseShopOwnershipDoc(
  sid: StoreId,
  data: Record<string, unknown>,
  hasPendingWrites?: boolean
): ShopOwnershipDoc {
  const rawRadius =
    typeof data.deliveryRadiusKm === 'number' &&
    Number.isFinite(data.deliveryRadiusKm) &&
    data.deliveryRadiusKm >= 0.5 &&
    data.deliveryRadiusKm <= 50
      ? Number(data.deliveryRadiusKm)
      : undefined;
  const rawMerchantUpiId =
    typeof data.merchantUpiId === 'string' && data.merchantUpiId.trim()
      ? data.merchantUpiId.trim()
      : undefined;
  const rawMerchantUpiName =
    typeof data.merchantUpiName === 'string' && data.merchantUpiName.trim()
      ? data.merchantUpiName.trim()
      : undefined;
  const rawOpeningTime =
    typeof data.openingTime === 'string' && isValidHHMM(data.openingTime)
      ? data.openingTime.trim()
      : undefined;
  const rawClosingTime =
    typeof data.closingTime === 'string' && isValidHHMM(data.closingTime)
      ? data.closingTime.trim()
      : undefined;
  const rawManualStatus: ShopStatusMode | undefined =
    data.manualStatus === 'auto' ||
    data.manualStatus === 'open' ||
    data.manualStatus === 'closed'
      ? data.manualStatus
      : undefined;
  return {
    shopId: sid,
    nameEn: String(data.nameEn ?? STORE_MAP[sid].nameEn),
    ownerUid: String(data.ownerUid ?? ''),
    deliveryRadiusKm: rawRadius,
    merchantUpiId: rawMerchantUpiId,
    merchantUpiName: rawMerchantUpiName,
    openingTime: rawOpeningTime,
    closingTime: rawClosingTime,
    manualStatus: rawManualStatus,
    updatedAtMs: toMillis(data.updatedAt),
    hasPendingWrites,
  };
}

function mapShopInventoryRecord(
  storeId: StoreId,
  productId: string,
  data: Record<string, unknown>
): ShopInventoryRecord {
  return {
    productId,
    storeId,
    stockQty: Number(data.stockQty ?? 0),
    stockBaseQty:
      typeof data.stockBaseQty === 'number'
        ? Number(data.stockBaseQty)
        : undefined,
    price: Number(data.price ?? 0),
    available: Boolean(data.available),
    minStockAlert: Number(data.minStockAlert ?? 5),
    minAlertBaseQty:
      typeof data.minAlertBaseQty === 'number'
        ? Number(data.minAlertBaseQty)
        : undefined,
    sellingUnit: data.sellingUnit as SellingUnit | undefined,
    baseUnit: data.baseUnit as BaseUnit | undefined,
    priceUnitBaseQty:
      typeof data.priceUnitBaseQty === 'number'
        ? Number(data.priceUnitBaseQty)
        : undefined,
    minOrderBaseQty:
      typeof data.minOrderBaseQty === 'number'
        ? Number(data.minOrderBaseQty)
        : undefined,
    stepBaseQty:
      typeof data.stepBaseQty === 'number'
        ? Number(data.stepBaseQty)
        : undefined,
    customUnitLabel:
      typeof data.customUnitLabel === 'string'
        ? data.customUnitLabel
        : undefined,
    expiryDate: typeof data.expiryDate === 'string' ? data.expiryDate : undefined,
    isCustom: Boolean(data.isCustom),
    nameEn: typeof data.nameEn === 'string' ? data.nameEn : undefined,
    nameKn: typeof data.nameKn === 'string' ? data.nameKn : undefined,
    nameHi: typeof data.nameHi === 'string' ? data.nameHi : undefined,
    brandName: typeof data.brandName === 'string' ? data.brandName : undefined,
    category: data.category as ProductCategory | undefined,
    subcategory:
      typeof data.subcategory === 'string' ? data.subcategory : undefined,
    packageSize:
      typeof data.packageSize === 'string' ? data.packageSize : undefined,
    unitEn: typeof data.unitEn === 'string' ? data.unitEn : undefined,
    unitKn: typeof data.unitKn === 'string' ? data.unitKn : undefined,
    image: typeof data.image === 'string' ? data.image : undefined,
    imageFormat:
      typeof data.imageFormat === 'string' ? data.imageFormat : undefined,
    priceUnavailable:
      typeof data.priceUnavailable === 'boolean'
        ? data.priceUnavailable
        : undefined,
    needsReview:
      typeof data.needsReview === 'boolean' ? data.needsReview : undefined,
    sourcePdfHash:
      typeof data.sourcePdfHash === 'string' ? data.sourcePdfHash : undefined,
    createdAtMs:
      typeof data.createdAtMs === 'number' ? data.createdAtMs : undefined,
    baseIdentity:
      typeof data.baseIdentity === 'string' ? data.baseIdentity : undefined,
    lastOrderId:
      typeof data.lastOrderId === 'string' ? data.lastOrderId : undefined,
    deleted: Boolean(data.deleted),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export interface LiveShopStatusUpdate {
  shopId: StoreId;
  openingTime: string;
  closingTime: string;
  manualStatus: ShopStatusMode;
  updatedAtMs: number;
  isSnapshot?: boolean;
}

const LIVE_SHOP_STATUS_CHANNEL = 'kiranasetu_live_shop_status';

function parseLiveShopStatusUpdate(
  raw: unknown,
  isSnapshot = false
): LiveShopStatusUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const shopId = typeof obj.shopId === 'string' ? (obj.shopId.trim() as StoreId) : null;
  if (!shopId || !STORE_MAP[shopId]) return null;
  const openingTime = typeof obj.openingTime === 'string' ? obj.openingTime.trim() : '';
  const closingTime = typeof obj.closingTime === 'string' ? obj.closingTime.trim() : '';
  if (!isValidHHMM(openingTime) || !isValidHHMM(closingTime)) return null;
  const manualStatus: ShopStatusMode =
    obj.manualStatus === 'open' || obj.manualStatus === 'closed' || obj.manualStatus === 'auto'
      ? obj.manualStatus
      : 'auto';
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs)
      ? obj.updatedAtMs
      : Date.now();
  return {
    shopId,
    openingTime,
    closingTime,
    manualStatus,
    updatedAtMs,
    isSnapshot,
  };
}

/**
 * Subscribes to instant live shop status updates via server SSE stream and same-browser BroadcastChannel.
 * Runs alongside Firestore onSnapshot so customer UI updates instantaneously without page refresh.
 */
export function subscribeLiveShopStatusStream(
  onStatusUpdate: (ev: LiveShopStatusUpdate) => void
): () => void {
  let closed = false;
  let eventSource: EventSource | null = null;
  let channel: BroadcastChannel | null = null;

  if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
    try {
      eventSource = new EventSource('/api/shops/live-status/stream');
      eventSource.addEventListener('snapshot', (msg) => {
        if (closed || !(msg instanceof MessageEvent)) return;
        try {
          const parsed = JSON.parse(String(msg.data ?? '{}')) as { shops?: unknown[] };
          if (Array.isArray(parsed.shops)) {
            for (const entry of parsed.shops) {
              const item = parseLiveShopStatusUpdate(entry, true);
              if (item) onStatusUpdate(item);
            }
          }
        } catch {
          // Ignore malformed SSE payload
        }
      });
      eventSource.addEventListener('shop-status', (msg) => {
        if (closed || !(msg instanceof MessageEvent)) return;
        try {
          const parsed = JSON.parse(String(msg.data ?? '{}')) as unknown;
          const item = parseLiveShopStatusUpdate(parsed, false);
          if (item) onStatusUpdate(item);
        } catch {
          // Ignore malformed SSE payload
        }
      });
    } catch {
      // Fallback gracefully to Firestore onSnapshot alone
    }
  }

  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(LIVE_SHOP_STATUS_CHANNEL);
      channel.onmessage = (msg) => {
        if (closed) return;
        const item = parseLiveShopStatusUpdate(msg.data, false);
        if (item) onStatusUpdate(item);
      };
    } catch {
      // Ignore BroadcastChannel unavailability
    }
  }

  return () => {
    closed = true;
    eventSource?.close();
    channel?.close();
  };
}

export function subscribeShopOwnerships(
  onUpdate: (shops: Partial<Record<StoreId, ShopOwnershipDoc>>) => void
): () => void {
  const q = query(collection(db, 'shops'), limit(10));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const next: Partial<Record<StoreId, ShopOwnershipDoc>> = {};
      snap.forEach((d) => {
        const sid = d.id as StoreId;
        if (STORE_MAP[sid]) {
          next[sid] = parseShopOwnershipDoc(
            sid,
            d.data() as Record<string, unknown>,
            d.metadata.hasPendingWrites
          );
        }
      });
      onUpdate(next);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'shops');
    }
  );
}

/**
 * Strictly isolated single-shop subscription for an authenticated Shop Owner.
 * Never reads or exposes any other registered shop.
 */
export function subscribeSingleShopOwnership(
  shopId: StoreId,
  onUpdate: (shopDoc: ShopOwnershipDoc | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const ref = doc(db, 'shops', shopId);
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(
        parseShopOwnershipDoc(
          shopId,
          snap.data() as Record<string, unknown>,
          snap.metadata.hasPendingWrites
        )
      );
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(err, OperationType.GET, `shops/${shopId}`);
    }
  );
}

/**
 * Queries strictly the single shop document owned by `uid` (used only if /users/{uid}.shopId
 * was not yet populated on a legacy owner account). Never returns other owners' shops.
 */
export async function getOwnerShopByUidOnce(
  uid: string
): Promise<StoreId | null> {
  const q = query(
    collection(db, 'shops'),
    where('ownerUid', '==', uid),
    limit(1)
  );
  try {
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const sid = snap.docs[0].id as StoreId;
    return STORE_MAP[sid] ? sid : null;
  } catch (err) {
    console.error('Error resolving single owned shop:', err);
    return null;
  }
}

export async function getShopOwnershipsOnce(): Promise<
  Partial<Record<StoreId, ShopOwnershipDoc>>
> {
  const q = query(collection(db, 'shops'), limit(10));
  try {
    const snap = await getDocs(q);
    const next: Partial<Record<StoreId, ShopOwnershipDoc>> = {};
    snap.forEach((d) => {
      const sid = d.id as StoreId;
      if (STORE_MAP[sid]) {
        next[sid] = parseShopOwnershipDoc(
          sid,
          d.data() as Record<string, unknown>
        );
      }
    });
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'shops');
  }
}

/**
 * Strictly isolated single-shop inventory subscription for an authenticated Shop Owner.
 * Never reads or subscribes to any other shop's inventory.
 */
export function subscribeSingleShopInventory(
  shopId: StoreId,
  onUpdate: (inv: Record<string, ShopInventoryRecord>) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'shops', shopId, 'inventory'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const shopMap: Record<string, ShopInventoryRecord> = {};
      snap.forEach((d) => {
        shopMap[d.id] = mapShopInventoryRecord(
          shopId,
          d.id,
          d.data() as Record<string, unknown>
        );
      });
      onUpdate(shopMap);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(
        err,
        OperationType.LIST,
        `shops/${shopId}/inventory`
      );
    }
  );
}

/**
 * Subscribes to live public inventory across all 4 registered neighborhood shops (Customer Portal ONLY).
 */
export function subscribeAllShopsInventory(
  onUpdate: (
    allInv: Record<StoreId, Record<string, ShopInventoryRecord>>
  ) => void
): () => void {
  const state: Record<StoreId, Record<string, ShopInventoryRecord>> = {
    'malgudi-angadi': {},
    'akki-bele-house': {},
    'sakkare-spice': {},
    'chitha-express': {},
  };

  const unsubs = STORES.map((store) => {
    const q = query(
      collection(db, 'shops', store.id, 'inventory'),
      limit(500)
    );
    return onSnapshot(
      q,
      (snap) => {
        const shopMap: Record<string, ShopInventoryRecord> = {};
        snap.forEach((d) => {
          shopMap[d.id] = mapShopInventoryRecord(
            store.id,
            d.id,
            d.data() as Record<string, unknown>
          );
        });
        state[store.id] = shopMap;
        onUpdate({
          'malgudi-angadi': { ...state['malgudi-angadi'] },
          'akki-bele-house': { ...state['akki-bele-house'] },
          'sakkare-spice': { ...state['sakkare-spice'] },
          'chitha-express': { ...state['chitha-express'] },
        });
      },
      (err) => {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `shops/${store.id}/inventory`
        );
      }
    );
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

/**
 * Subscribes to private cost prices for ONE shop.
 * Must ONLY be invoked when the signed-in user is verified as the owner of `shopId`.
 */
export function subscribeShopCosts(
  shopId: StoreId,
  onUpdate: (costs: Record<string, ShopProductCostRecord>) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(
    collection(db, 'shops', shopId, 'inventoryCosts'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const next: Record<string, ShopProductCostRecord> = {};
      snap.forEach((d) => {
        const data = d.data();
        next[d.id] = {
          productId: d.id,
          storeId: shopId,
          costPrice: Number(data.costPrice ?? 0),
          updatedAtMs: toMillis(data.updatedAt),
        };
      });
      onUpdate(next);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(
        err,
        OperationType.LIST,
        `shops/${shopId}/inventoryCosts`
      );
    }
  );
}

/**
 * Private Shop Owner WhatsApp settings (strictly Shop Owner ONLY in Firestore rules).
 */
export async function getShopPrivateWhatsapp(
  shopId: StoreId
): Promise<string | null> {
  try {
    const ref = doc(db, 'shops', shopId, 'privateSettings', 'notifications');
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const num = snap.data()?.whatsappNumber;
    return typeof num === 'string' && num.trim().length >= 6 ? num.trim() : null;
  } catch (err) {
    console.error(`Error reading private WhatsApp for ${shopId}:`, err);
    return null;
  }
}

export async function upsertShopPrivateWhatsapp(
  shopId: StoreId,
  whatsappNumber: string
): Promise<void> {
  const ref = doc(db, 'shops', shopId, 'privateSettings', 'notifications');
  try {
    await setDoc(ref, {
      storeId: shopId,
      whatsappNumber: whatsappNumber.trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `shops/${shopId}/privateSettings/notifications`
    );
  }
}

/**
 * Creates a brand-new authenticated user account record with immutable role ('customer' or 'owner').
 */
export async function createUserAccountDoc(params: {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  shopId?: StoreId;
  phone?: string;
  address?: string;
}): Promise<UserAccount> {
  const ref = doc(db, 'users', params.uid);
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 160);
  const cleanName = (params.name.trim() || cleanEmail.split('@')[0] || 'User').slice(0, 100);
  const cleanPhone = (params.phone ?? '').trim().slice(0, 24);
  const cleanAddress = (params.address ?? '').trim().slice(0, 240);
  const cleanShopId =
    params.role === 'owner' && params.shopId && STORE_MAP[params.shopId]
      ? params.shopId
      : undefined;

  const payload: Record<string, unknown> = {
    uid: params.uid,
    email: cleanEmail,
    name: cleanName,
    role: params.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanShopId) payload.shopId = cleanShopId;
  if (cleanPhone) payload.phone = cleanPhone;
  if (cleanAddress) payload.address = cleanAddress;

  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${params.uid}`);
  }

  if (params.role === 'customer') {
    await upsertCustomerProfileDoc({
      customerId: params.uid,
      email: cleanEmail,
      name: cleanName,
      mobile: cleanPhone,
      whatsappNumber: cleanPhone,
      whatsappConsent: false,
      address: cleanAddress,
    });
  }

  return {
    uid: params.uid,
    email: cleanEmail,
    name: cleanName,
    role: params.role,
    shopId: cleanShopId,
    phone: cleanPhone || undefined,
    address: cleanAddress || undefined,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

/**
 * Permanently binds an unmigrated legacy Shop Owner account's /users/{uid}.shopId
 * to the single shop they already own in Firestore.
 */
export async function bindOwnerShopIdOnce(
  uid: string,
  shopId: StoreId
): Promise<void> {
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      shopId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Loads the signed-in user's role, bound shopId (for owners), & account document from /users/{uid}.
 */
export async function getUserAccountDoc(uid: string): Promise<UserAccount | null> {
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const d = snap.data();
    const role: UserRole = d.role === 'owner' ? 'owner' : 'customer';
    const rawShopId =
      typeof d.shopId === 'string' ? (d.shopId.trim() as StoreId) : undefined;
    const shopId =
      role === 'owner' && rawShopId && STORE_MAP[rawShopId]
        ? rawShopId
        : undefined;
    return {
      uid: String(d.uid ?? uid),
      email: String(d.email ?? ''),
      name: String(d.name ?? ''),
      role,
      shopId,
      phone: typeof d.phone === 'string' ? d.phone : undefined,
      address: typeof d.address === 'string' ? d.address : undefined,
      createdAtMs: toMillis(d.createdAt),
      updatedAtMs: toMillis(d.updatedAt),
    };
  } catch (err) {
    console.error('Error reading user account doc:', err);
    return null;
  }
}

/**
 * Updates mutable profile fields on /users/{uid} (never mutates immutable role or createdAt).
 */
export async function updateUserAccountProfile(
  uid: string,
  updates: { name: string; phone?: string; address?: string }
): Promise<void> {
  const ref = doc(db, 'users', uid);
  const cleanName = updates.name.trim().slice(0, 100);
  const cleanPhone = (updates.phone ?? '').trim().slice(0, 24);
  const cleanAddress = (updates.address ?? '').trim().slice(0, 240);

  try {
    await updateDoc(ref, {
      name: cleanName || 'User',
      phone: cleanPhone,
      address: cleanAddress,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Private Customer Profile persisted in Firestore under /customers/{uid}.
 */
export async function upsertCustomerProfileDoc(
  profile: CustomerProfile
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const ref = doc(db, 'customers', user.uid);
  const cleanEmail = (profile.email || user.email || '').trim().toLowerCase().slice(0, 160);
  const cleanMobile = (profile.mobile || '').trim().slice(0, 24);
  const cleanWhatsapp = (profile.whatsappNumber || cleanMobile).trim().slice(0, 24);
  const payload: Record<string, unknown> = {
    uid: user.uid,
    email: cleanEmail,
    name: (profile.name.trim() || user.displayName || 'Customer').slice(0, 100),
    mobile: cleanMobile,
    whatsappNumber: cleanWhatsapp,
    whatsappConsent: Boolean(profile.whatsappConsent),
    address: (profile.address || '').trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  };
  if (profile.activeAddressId && profile.activeAddressId.trim()) {
    payload.activeAddressId = profile.activeAddressId.trim().slice(0, 64);
  }
  if (
    typeof profile.lat === 'number' &&
    Number.isFinite(profile.lat) &&
    profile.lat >= -90 &&
    profile.lat <= 90 &&
    typeof profile.lng === 'number' &&
    Number.isFinite(profile.lng) &&
    profile.lng >= -180 &&
    profile.lng <= 180
  ) {
    payload.lat = Number(profile.lat.toFixed(6));
    payload.lng = Number(profile.lng.toFixed(6));
  }
  try {
    await setDoc(ref, payload);
  } catch (err) {
    console.error('Error syncing customer profile to Firestore:', err);
  }
}

export async function getCustomerProfileDoc(): Promise<CustomerProfile | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const ref = doc(db, 'customers', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      customerId: user.uid,
      email: String(d.email ?? user.email ?? ''),
      name: String(d.name ?? user.displayName ?? ''),
      mobile: String(d.mobile ?? ''),
      whatsappNumber: String(d.whatsappNumber ?? ''),
      whatsappConsent: Boolean(d.whatsappConsent),
      address: String(d.address ?? ''),
      activeAddressId:
        typeof d.activeAddressId === 'string' && d.activeAddressId.trim()
          ? d.activeAddressId
          : undefined,
      lat: typeof d.lat === 'number' && Number.isFinite(d.lat) ? d.lat : undefined,
      lng: typeof d.lng === 'number' && Number.isFinite(d.lng) ? d.lng : undefined,
      updatedAtMs: toMillis(d.updatedAt),
    };
  } catch {
    return null;
  }
}

function mapSavedAddressDoc(
  id: string,
  data: Record<string, unknown>
): SavedAddress {
  const rawLabel = String(data.label ?? 'Home');
  const label: AddressLabel =
    rawLabel === 'Work' || rawLabel === 'Other' ? rawLabel : 'Home';
  return {
    id,
    uid: String(data.uid ?? ''),
    label,
    houseNumber: String(data.houseNumber ?? ''),
    streetName: String(data.streetName ?? ''),
    area: String(data.area ?? ''),
    landmark: String(data.landmark ?? ''),
    city: String(data.city ?? ''),
    pincode: String(data.pincode ?? ''),
    formattedAddress: String(data.formattedAddress ?? ''),
    lat: Number(data.lat ?? 0),
    lng: Number(data.lng ?? 0),
    isDefault: Boolean(data.isDefault),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Real-time subscription to a customer's saved addresses at /customers/{uid}/addresses.
 */
export function subscribeCustomerAddresses(
  uid: string,
  onUpdate: (addresses: SavedAddress[]) => void
): () => void {
  const q = query(
    collection(db, 'customers', uid, 'addresses'),
    where('uid', '==', uid),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapSavedAddressDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
        });
      onUpdate(list);
    },
    (err) => {
      handleFirestoreError(
        err,
        OperationType.LIST,
        `customers/${uid}/addresses`
      );
    }
  );
}

export interface SaveCustomerAddressInput {
  id?: string;
  label: AddressLabel;
  houseNumber: string;
  streetName: string;
  area: string;
  landmark: string;
  city: string;
  pincode: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  setAsDefault?: boolean;
}

/**
 * Creates or updates a saved address under /customers/{uid}/addresses/{addressId}
 * and synchronizes active delivery coordinates + formattedAddress onto /customers/{uid} & /users/{uid}.
 */
export async function saveCustomerAddress(
  uid: string,
  input: SaveCustomerAddressInput,
  existingAddresses: SavedAddress[],
  currentProfile: CustomerProfile
): Promise<SavedAddress> {
  const isEditing = Boolean(
    input.id && existingAddresses.some((a) => a.id === input.id)
  );
  const addressId = isEditing
    ? input.id!
    : `addr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const shouldBeDefault = input.setAsDefault ?? true;
  const safeLat = Math.max(-90, Math.min(90, Number(input.lat.toFixed(6))));
  const safeLng = Math.max(-180, Math.min(180, Number(input.lng.toFixed(6))));
  const cleanHouse = input.houseNumber.trim().slice(0, 80);
  const cleanStreet = input.streetName.trim().slice(0, 120);
  const cleanArea = input.area.trim().slice(0, 120);
  const cleanLandmark = input.landmark.trim().slice(0, 120);
  const cleanCity = input.city.trim().slice(0, 80);
  const cleanPincode = input.pincode.trim().slice(0, 12);
  const cleanFormatted = (
    input.formattedAddress.trim() ||
    `${safeLat.toFixed(5)}, ${safeLng.toFixed(5)}`
  ).slice(0, 240);

  const addrRef = doc(db, 'customers', uid, 'addresses', addressId);
  const batch = writeBatch(db);

  if (shouldBeDefault) {
    for (const prev of existingAddresses) {
      if (prev.id !== addressId && prev.isDefault) {
        const prevRef = doc(db, 'customers', uid, 'addresses', prev.id);
        batch.update(prevRef, {
          isDefault: false,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  if (isEditing) {
    batch.update(addrRef, {
      label: input.label,
      houseNumber: cleanHouse,
      streetName: cleanStreet,
      area: cleanArea,
      landmark: cleanLandmark,
      city: cleanCity,
      pincode: cleanPincode,
      formattedAddress: cleanFormatted,
      lat: safeLat,
      lng: safeLng,
      isDefault: shouldBeDefault,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(addrRef, {
      id: addressId,
      uid,
      label: input.label,
      houseNumber: cleanHouse,
      streetName: cleanStreet,
      area: cleanArea,
      landmark: cleanLandmark,
      city: cleanCity,
      pincode: cleanPincode,
      formattedAddress: cleanFormatted,
      lat: safeLat,
      lng: safeLng,
      isDefault: shouldBeDefault,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      isEditing ? OperationType.UPDATE : OperationType.CREATE,
      `customers/${uid}/addresses/${addressId}`
    );
  }

  if (shouldBeDefault) {
    await Promise.all([
      upsertCustomerProfileDoc({
        ...currentProfile,
        address: cleanFormatted,
        activeAddressId: addressId,
        lat: safeLat,
        lng: safeLng,
      }),
      updateUserAccountProfile(uid, {
        name: currentProfile.name || 'Customer',
        phone: currentProfile.mobile,
        address: cleanFormatted,
      }).catch(() => undefined),
    ]);
  }

  return {
    id: addressId,
    uid,
    label: input.label,
    houseNumber: cleanHouse,
    streetName: cleanStreet,
    area: cleanArea,
    landmark: cleanLandmark,
    city: cleanCity,
    pincode: cleanPincode,
    formattedAddress: cleanFormatted,
    lat: safeLat,
    lng: safeLng,
    isDefault: shouldBeDefault,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

/**
 * Switches the customer's active/preferred saved address and syncs coordinates to Firestore.
 */
export async function selectDefaultCustomerAddress(
  uid: string,
  target: SavedAddress,
  existingAddresses: SavedAddress[],
  currentProfile: CustomerProfile
): Promise<void> {
  const batch = writeBatch(db);
  for (const addr of existingAddresses) {
    const nextDefault = addr.id === target.id;
    if (addr.isDefault !== nextDefault) {
      batch.update(doc(db, 'customers', uid, 'addresses', addr.id), {
        isDefault: nextDefault,
        updatedAt: serverTimestamp(),
      });
    }
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `customers/${uid}/addresses/${target.id}`
    );
  }

  await Promise.all([
    upsertCustomerProfileDoc({
      ...currentProfile,
      address: target.formattedAddress,
      activeAddressId: target.id,
      lat: target.lat,
      lng: target.lng,
    }),
    updateUserAccountProfile(uid, {
      name: currentProfile.name || 'Customer',
      phone: currentProfile.mobile,
      address: target.formattedAddress,
    }).catch(() => undefined),
  ]);
}

/**
 * Deletes a saved address from /customers/{uid}/addresses/{addressId}.
 */
export async function deleteCustomerAddress(
  uid: string,
  addressId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customers', uid, 'addresses', addressId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `customers/${uid}/addresses/${addressId}`
    );
  }
}

function mapOrderDoc(id: string, data: Record<string, unknown>): KiranaOrder {
  return {
    id,
    orderNumber: String(data.orderNumber ?? ''),
    storeId: data.storeId as StoreId,
    customerUid: String(data.customerUid ?? ''),
    customerEmail:
      typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
    customerName: String(data.customerName ?? ''),
    customerPhone: String(data.customerPhone ?? ''),
    customerWhatsapp:
      typeof data.customerWhatsapp === 'string'
        ? data.customerWhatsapp
        : undefined,
    customerWhatsappConsent:
      typeof data.customerWhatsappConsent === 'boolean'
        ? data.customerWhatsappConsent
        : undefined,
    customerAddress: String(data.customerAddress ?? ''),
    fulfilmentMode: (data.fulfilmentMode as FulfilmentMode) ?? 'self-pickup',
    paymentMethod: (data.paymentMethod as PaymentMethod) ?? 'COD',
    paymentChannel:
      typeof data.paymentChannel === 'string'
        ? (data.paymentChannel as UpiChannel)
        : undefined,
    paymentStatus: (data.paymentStatus as PaymentStatus) ?? 'Pending',
    merchantUpiId:
      typeof data.merchantUpiId === 'string' ? data.merchantUpiId : undefined,
    utrNumber:
      typeof data.utrNumber === 'string' ? data.utrNumber : undefined,
    paymentScreenshotUrl:
      typeof data.paymentScreenshotUrl === 'string'
        ? data.paymentScreenshotUrl
        : undefined,
    transactionId:
      typeof data.transactionId === 'string'
        ? data.transactionId
        : typeof data.utrNumber === 'string'
          ? data.utrNumber
          : undefined,
    checkoutAttemptId:
      typeof data.checkoutAttemptId === 'string' ? data.checkoutAttemptId : undefined,
    paymentVerifiedAtMs: data.paymentVerifiedAt
      ? toMillis(data.paymentVerifiedAt)
      : undefined,
    verifiedByUid:
      typeof data.verifiedByUid === 'string' ? data.verifiedByUid : undefined,
    verifiedByName:
      typeof data.verifiedByName === 'string' ? data.verifiedByName : undefined,
    verificationNote:
      typeof data.verificationNote === 'string' ? data.verificationNote : undefined,
    stockDeducted:
      typeof data.stockDeducted === 'boolean' ? data.stockDeducted : undefined,
    status: (data.status as OrderStatus) ?? 'Order Confirmed',
    items: Array.isArray(data.items) ? (data.items as KiranaOrderItem[]) : [],
    totalItems: Number(data.totalItems ?? 0),
    subtotal: Number(data.subtotal ?? 0),
    discount: Number(data.discount ?? 0),
    deliveryFee: Number(data.deliveryFee ?? 0),
    grandTotal: Number(data.grandTotal ?? 0),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Subscribes strictly to orders belonging to `shopId` (shop owner only).
 */
export function subscribeShopOrders(
  shopId: StoreId,
  onUpdate: (orders: KiranaOrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(
    collection(db, 'orders'),
    where('storeId', '==', shopId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: KiranaOrder[] = [];
      snap.forEach((d) => {
        list.push(mapOrderDoc(d.id, d.data() as Record<string, unknown>));
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(list);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(err, OperationType.LIST, 'orders');
    }
  );
}

/**
 * Subscribes strictly to orders placed by the signed-in customer.
 */
export function subscribeCustomerOrders(
  customerUid: string,
  onUpdate: (orders: KiranaOrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = query(
    collection(db, 'orders'),
    where('customerUid', '==', customerUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: KiranaOrder[] = [];
      snap.forEach((d) => {
        list.push(mapOrderDoc(d.id, d.data() as Record<string, unknown>));
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(list);
    },
    (err) => {
      onError?.(err);
      handleFirestoreError(err, OperationType.LIST, 'orders');
    }
  );
}

export interface AvailableRegistrationShop {
  shopId: StoreId;
  nameEn: string;
  nameKn: string;
  areaEn: string;
  available: boolean;
}

/**
 * Fetches ONLY unclaimed shop registration slots from the server (never exposes
 * existing owner UIDs, inventory, orders, or merchant settings).
 */
export async function fetchAvailableRegistrationShops(): Promise<
  AvailableRegistrationShop[]
> {
  const res = await fetch('/api/owner/available-shops');
  if (!res.ok) {
    throw new Error('Could not load available shop registration slots.');
  }
  const data = (await res.json()) as {
    shops?: AvailableRegistrationShop[];
  };
  return Array.isArray(data.shops) ? data.shops : [];
}

async function seedShopInitialInventoryIfEmpty(shopId: StoreId): Promise<void> {
  const existingSnap = await getDocs(
    collection(db, 'shops', shopId, 'inventory')
  );
  const existingById = new Map<string, Record<string, unknown>>();
  existingSnap.forEach((docSnap) => {
    existingById.set(docSnap.id, docSnap.data());
  });

  const itemsToSeed = PRODUCTS.filter((product) => {
    const existing = existingById.get(product.id);
    if (!existing) return true;
    const isLegacyStub =
      !existing.deleted &&
      !existing.isCustom &&
      Number(existing.price ?? 0) <= 0 &&
      !existing.lastOrderId &&
      Number(existing.stockBaseQty ?? existing.stockQty ?? 0) === 0;
    return isLegacyStub;
  });

  const BATCH_LIMIT = 400;
  for (let i = 0; i < itemsToSeed.length; i += BATCH_LIMIT) {
    const chunk = itemsToSeed.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    for (const product of chunk) {
      const available = Boolean(product.initialStock[shopId]);
      const unitCfg = deriveDefaultUnitConfig(product);
      const stockBaseQty = available
        ? Math.round(product.defaultStockQty * unitCfg.priceUnitBaseQty)
        : 0;
      const minAlertBaseQty = Math.round(
        product.defaultMinAlert * unitCfg.priceUnitBaseQty
      );
      const invRef = doc(db, 'shops', shopId, 'inventory', product.id);
      const resolvedPrice = Math.max(1, product.price);
      batch.set(invRef, {
        productId: product.id,
        storeId: shopId,
        stockQty: stockBaseQty,
        stockBaseQty,
        price: resolvedPrice,
        available: stockBaseQty > 0,
        minStockAlert: minAlertBaseQty,
        minAlertBaseQty,
        sellingUnit: unitCfg.sellingUnit,
        baseUnit: unitCfg.baseUnit,
        priceUnitBaseQty: unitCfg.priceUnitBaseQty,
        minOrderBaseQty: unitCfg.minOrderBaseQty,
        stepBaseQty: unitCfg.stepBaseQty,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

/**
 * Atomically registers a new Shop Owner account (/users/{uid}) bound permanently to
 * ONE unique registered shop (/shops/{shopId}) in a single Firestore transaction.
 */
export async function registerShopOwnerWithShop(params: {
  uid: string;
  email: string;
  name: string;
  shopId: StoreId;
}): Promise<UserAccount> {
  const store = STORE_MAP[params.shopId];
  if (!store) {
    throw new Error('Invalid shop selected.');
  }

  const userRef = doc(db, 'users', params.uid);
  const shopRef = doc(db, 'shops', params.shopId);
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 160);
  const cleanName = (params.name.trim() || cleanEmail.split('@')[0] || 'Owner').slice(0, 100);

  try {
    await runTransaction(db, async (tx) => {
      const existingShopSnap = await tx.get(shopRef);
      const existingData = existingShopSnap.exists()
        ? existingShopSnap.data()
        : null;
      const currentOwnerUid =
        typeof existingData?.ownerUid === 'string'
          ? existingData.ownerUid.trim()
          : '';

      if (currentOwnerUid && currentOwnerUid !== params.uid) {
        throw new Error(
          'This shop is already registered to another Shop Owner.'
        );
      }

      const existingRadius =
        existingData && typeof existingData.deliveryRadiusKm === 'number'
          ? clampDeliveryRadiusKm(Number(existingData.deliveryRadiusKm))
          : store.defaultDeliveryRadiusKm;

      tx.set(userRef, {
        uid: params.uid,
        email: cleanEmail,
        name: cleanName,
        role: 'owner',
        shopId: params.shopId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (existingShopSnap.exists()) {
        tx.update(shopRef, {
          nameEn: store.nameEn,
          ownerUid: params.uid,
          deliveryRadiusKm: existingRadius,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(shopRef, {
          shopId: params.shopId,
          nameEn: store.nameEn,
          ownerUid: params.uid,
          deliveryRadiusKm: existingRadius,
          updatedAt: serverTimestamp(),
        });
      }
    });

    await seedShopInitialInventoryIfEmpty(params.shopId);

    return {
      uid: params.uid,
      email: cleanEmail,
      name: cleanName,
      role: 'owner',
      shopId: params.shopId,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('already registered to another')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `shops/${params.shopId}`);
  }
}

/**
 * One-time atomic claim & permanent shopId binding for legacy owner accounts that had
 * no shop bound yet. Strictly rejects if the user already owns a different shop.
 */
export async function claimShopOwnership(shopId: StoreId): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with your shop owner account first.');

  const store = STORE_MAP[shopId];
  const userRef = doc(db, 'users', user.uid);
  const shopRef = doc(db, 'shops', shopId);

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, existingShopSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(shopRef),
      ]);

      if (!userSnap.exists() || userSnap.data()?.role !== 'owner') {
        throw new Error('Only Shop Owner accounts can register a shop.');
      }

      const boundShopId = userSnap.data()?.shopId;
      if (typeof boundShopId === 'string' && boundShopId && boundShopId !== shopId) {
        throw new Error(
          'Your account is already bound to your registered shop and cannot access other shops.'
        );
      }

      const existingData = existingShopSnap.exists()
        ? existingShopSnap.data()
        : null;
      const currentOwnerUid =
        typeof existingData?.ownerUid === 'string'
          ? existingData.ownerUid.trim()
          : '';

      if (currentOwnerUid && currentOwnerUid !== user.uid) {
        throw new Error('This shop is already registered to another Shop Owner.');
      }

      const existingRadius =
        existingData && typeof existingData.deliveryRadiusKm === 'number'
          ? clampDeliveryRadiusKm(Number(existingData.deliveryRadiusKm))
          : store.defaultDeliveryRadiusKm;

      if (!boundShopId) {
        tx.update(userRef, {
          shopId,
          updatedAt: serverTimestamp(),
        });
      }

      if (existingShopSnap.exists()) {
        tx.update(shopRef, {
          nameEn: store.nameEn,
          ownerUid: user.uid,
          deliveryRadiusKm: existingRadius,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(shopRef, {
          shopId,
          nameEn: store.nameEn,
          ownerUid: user.uid,
          deliveryRadiusKm: existingRadius,
          updatedAt: serverTimestamp(),
        });
      }
    });

    await seedShopInitialInventoryIfEmpty(shopId);
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already bound') ||
        err.message.includes('already registered'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}`);
  }
}

/**
 * Updates the shop owner's configured maximum delivery radius (0.5 to 50 km) on /shops/{shopId}.
 * Strictly permitted ONLY for the verified owner of `shopId` by Firestore security rules.
 */
export async function updateShopDeliveryRadius(
  shopId: StoreId,
  deliveryRadiusKm: number
): Promise<number> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your shop owner account first.');
  }
  const safeRadius = clampDeliveryRadiusKm(deliveryRadiusKm);
  const shopRef = doc(db, 'shops', shopId);
  try {
    await updateDoc(shopRef, {
      deliveryRadiusKm: safeRadius,
      updatedAt: serverTimestamp(),
    });
    return safeRadius;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`);
  }
}

/**
 * Updates the shop owner's configurable Merchant UPI ID and Merchant Display Name on /shops/{shopId}.
 * Strictly permitted ONLY for the verified owner of `shopId` by Firestore security rules.
 */
export async function updateShopMerchantUpiConfig(
  shopId: StoreId,
  merchantUpiId: string,
  merchantUpiName: string
): Promise<{ merchantUpiId: string; merchantUpiName: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your shop owner account first.');
  }
  const cleanUpiId = merchantUpiId.trim().slice(0, 100);
  const cleanName = (merchantUpiName.trim() || STORE_MAP[shopId].nameEn).slice(0, 80);
  const shopRef = doc(db, 'shops', shopId);
  try {
    await updateDoc(shopRef, {
      merchantUpiId: cleanUpiId,
      merchantUpiName: cleanName,
      updatedAt: serverTimestamp(),
    });
    return { merchantUpiId: cleanUpiId, merchantUpiName: cleanName };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`);
  }
}

/**
 * Updates the shop owner's opening time, closing time, and manual/auto shop status on /shops/{shopId}.
 * Strictly permitted ONLY for the verified owner of `shopId` by Firestore security rules.
 */
export async function updateShopTimingsAndStatus(
  shopId: StoreId,
  payload: {
    openingTime: string;
    closingTime: string;
    manualStatus: ShopStatusMode;
  }
): Promise<{
  openingTime: string;
  closingTime: string;
  manualStatus: ShopStatusMode;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your shop owner account first.');
  }
  const openClean = payload.openingTime.trim();
  const closeClean = payload.closingTime.trim();
  if (!isValidHHMM(openClean) || !isValidHHMM(closeClean)) {
    throw new Error('Please enter valid opening and closing times (HH:MM).');
  }
  if (openClean === closeClean) {
    throw new Error('Opening time and closing time cannot be identical.');
  }
  const safeStatus: ShopStatusMode =
    payload.manualStatus === 'open' || payload.manualStatus === 'closed'
      ? payload.manualStatus
      : 'auto';

  const shopRef = doc(db, 'shops', shopId);
  try {
    await updateDoc(shopRef, {
      openingTime: openClean,
      closingTime: closeClean,
      manualStatus: safeStatus,
      updatedAt: serverTimestamp(),
    });

    const liveEvent: LiveShopStatusUpdate = {
      shopId,
      openingTime: openClean,
      closingTime: closeClean,
      manualStatus: safeStatus,
      updatedAtMs: Date.now(),
    };

    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(LIVE_SHOP_STATUS_CHANNEL);
        ch.postMessage(liveEvent);
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors
      }
    }

    void user
      .getIdToken()
      .then((idToken) =>
        fetch(`/api/owner/shops/${encodeURIComponent(shopId)}/live-status`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            openingTime: openClean,
            closingTime: closeClean,
            manualStatus: safeStatus,
          }),
        })
      )
      .catch(() => null);

    return {
      openingTime: openClean,
      closingTime: closeClean,
      manualStatus: safeStatus,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`);
  }
}

export interface UpsertInventoryPayload {
  productId: string;
  /** Canonical stock quantity in base units (g / ml / pcs) */
  stockBaseQty: number;
  price: number;
  available: boolean;
  /** Canonical minimum stock alert in base units (g / ml / pcs) */
  minAlertBaseQty: number;
  sellingUnit: SellingUnit;
  priceUnitBaseQty: number;
  minOrderBaseQty: number;
  stepBaseQty: number;
  customUnitLabel?: string;
  expiryDate?: string;
  isCustom?: boolean;
  deleted?: boolean;
  nameEn?: string;
  nameKn?: string;
  nameHi?: string;
  brandName?: string;
  category?: ProductCategory;
  subcategory?: string;
  packageSize?: string;
  unitEn?: string;
  unitKn?: string;
  image?: string;
  imageFormat?: string;
  priceUnavailable?: boolean;
  needsReview?: boolean;
  sourcePdfHash?: string;
  createdAtMs?: number;
  baseIdentity?: string;
}

export async function upsertShopInventoryItem(
  shopId: StoreId,
  payload: UpsertInventoryPayload
): Promise<void> {
  const invRef = doc(db, 'shops', shopId, 'inventory', payload.productId);
  const safeBaseStock = Math.max(0, Math.round(payload.stockBaseQty));
  const safeMinAlert = Math.max(0, Math.round(payload.minAlertBaseQty));
  const baseUnit = getBaseUnitForSellingUnit(payload.sellingUnit);
  const roundedPrice = Math.max(0, Math.round(payload.price * 100) / 100);
  const isUnpriced = Boolean(payload.priceUnavailable) || roundedPrice <= 0;

  const docData: Record<string, unknown> = {
    productId: payload.productId,
    storeId: shopId,
    stockQty: safeBaseStock,
    stockBaseQty: safeBaseStock,
    price: isUnpriced ? 0 : roundedPrice,
    priceUnavailable: isUnpriced,
    available: Boolean(payload.available) && safeBaseStock > 0 && !payload.deleted,
    minStockAlert: safeMinAlert,
    minAlertBaseQty: safeMinAlert,
    sellingUnit: payload.sellingUnit,
    baseUnit,
    priceUnitBaseQty: Math.max(1, Math.round(payload.priceUnitBaseQty)),
    minOrderBaseQty: Math.max(1, Math.round(payload.minOrderBaseQty)),
    stepBaseQty: Math.max(1, Math.round(payload.stepBaseQty)),
    updatedAt: serverTimestamp(),
  };

  if (payload.customUnitLabel && payload.customUnitLabel.trim()) {
    docData.customUnitLabel = payload.customUnitLabel.trim().slice(0, 30);
  }
  if (payload.expiryDate !== undefined && payload.expiryDate.trim()) {
    docData.expiryDate = payload.expiryDate.trim();
  }
  if (payload.deleted !== undefined) {
    docData.deleted = Boolean(payload.deleted);
  }
  if (payload.isCustom) {
    docData.isCustom = true;
  }
  if (payload.nameEn && payload.nameEn.trim()) {
    docData.nameEn = payload.nameEn.trim().slice(0, 120);
  }
  if (payload.nameKn !== undefined && payload.nameKn.trim()) {
    docData.nameKn = payload.nameKn.trim().slice(0, 120);
  }
  if (payload.nameHi !== undefined && payload.nameHi.trim()) {
    docData.nameHi = payload.nameHi.trim().slice(0, 120);
  }
  if (payload.brandName !== undefined && payload.brandName.trim()) {
    docData.brandName = payload.brandName.trim().slice(0, 100);
  }
  if (payload.category) {
    docData.category = String(payload.category).trim().slice(0, 80);
  }
  if (payload.subcategory !== undefined && payload.subcategory.trim()) {
    docData.subcategory = payload.subcategory.trim().slice(0, 80);
  }
  if (payload.packageSize !== undefined && payload.packageSize.trim()) {
    docData.packageSize = payload.packageSize.trim().slice(0, 40);
  }
  if (payload.unitEn && payload.unitEn.trim()) {
    docData.unitEn = payload.unitEn.trim().slice(0, 40);
  }
  if (payload.unitKn && payload.unitKn.trim()) {
    docData.unitKn = payload.unitKn.trim().slice(0, 40);
  }
  if (payload.image && payload.image.trim()) {
    docData.image = payload.image.trim().slice(0, 300);
  }
  if (payload.imageFormat && ['jpg', 'jpeg', 'png'].includes(payload.imageFormat.toLowerCase())) {
    docData.imageFormat = payload.imageFormat.toLowerCase();
  }
  if (typeof payload.needsReview === 'boolean') {
    docData.needsReview = payload.needsReview;
  }
  if (payload.sourcePdfHash && payload.sourcePdfHash.trim()) {
    docData.sourcePdfHash = payload.sourcePdfHash.trim().slice(0, 64);
  }
  if (typeof payload.createdAtMs === 'number' && Number.isFinite(payload.createdAtMs) && payload.createdAtMs >= 0) {
    docData.createdAtMs = Math.round(payload.createdAtMs);
  }
  if (payload.baseIdentity && payload.baseIdentity.trim()) {
    docData.baseIdentity = payload.baseIdentity.trim().slice(0, 60);
  } else if (payload.isCustom && payload.nameEn) {
    docData.baseIdentity = payload.nameEn
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48);
  }

  try {
    await setDoc(invRef, docData);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `shops/${shopId}/inventory/${payload.productId}`
    );
  }
}

/**
 * Adds incoming stock arrival atomically to a product's current stock in canonical base units.
 * Works safely even if the product's inventory doc was not previously created in Firestore.
 */
export async function receiveStockArrival(
  shopId: StoreId,
  product: Product,
  addBaseQty: number,
  existingInv?: ShopInventoryRecord
): Promise<number> {
  const safeAdd = Math.max(1, Math.round(addBaseQty));
  const invRef = doc(db, 'shops', shopId, 'inventory', product.id);
  const defCfg = deriveDefaultUnitConfig(product);
  const resolvedUnit = existingInv?.sellingUnit ?? defCfg.sellingUnit;
  const resolvedBase = existingInv?.baseUnit ?? getBaseUnitForSellingUnit(resolvedUnit);

  try {
    let nextStock = safeAdd;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(invRef);
      if (snap.exists()) {
        const data = snap.data();
        const currentBase =
          typeof data.stockBaseQty === 'number'
            ? Number(data.stockBaseQty)
            : Number(data.stockQty ?? 0);
        nextStock = Math.max(0, Math.round(currentBase + safeAdd));
        tx.update(invRef, {
          stockQty: nextStock,
          stockBaseQty: nextStock,
          available: nextStock > 0,
          deleted: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        const defaultStockBase = product.initialStock[shopId]
          ? Math.round(product.defaultStockQty * defCfg.priceUnitBaseQty)
          : 0;
        const defaultMinBase = Math.round(
          product.defaultMinAlert * defCfg.priceUnitBaseQty
        );
        nextStock = Math.max(0, Math.round(defaultStockBase + safeAdd));
        const isUnpriced = Boolean(product.priceUnavailable) || product.price <= 0;
        tx.set(invRef, {
          productId: product.id,
          storeId: shopId,
          stockQty: nextStock,
          stockBaseQty: nextStock,
          price: isUnpriced ? 0 : product.price,
          ...(isUnpriced ? { priceUnavailable: true } : {}),
          available: nextStock > 0,
          minStockAlert: defaultMinBase,
          minAlertBaseQty: defaultMinBase,
          sellingUnit: resolvedUnit,
          baseUnit: resolvedBase,
          priceUnitBaseQty: defCfg.priceUnitBaseQty,
          minOrderBaseQty: defCfg.minOrderBaseQty,
          stepBaseQty: defCfg.stepBaseQty,
          updatedAt: serverTimestamp(),
        });
      }
    });
    return nextStock;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `shops/${shopId}/inventory/${product.id}`
    );
  }
}

/**
 * Deletes a product strictly for this shop (never affects other shops).
 * - Custom shop products: permanently deletes the inventory & private cost document.
 * - Default catalog products: marks `deleted: true, available: false, stockBaseQty: 0` for this shop only.
 */
export async function deleteShopProduct(
  shopId: StoreId,
  product: Product,
  existingInv?: ShopInventoryRecord
): Promise<void> {
  const invRef = doc(db, 'shops', shopId, 'inventory', product.id);
  const costRef = doc(db, 'shops', shopId, 'inventoryCosts', product.id);
  try {
    if (product.isCustom) {
      await deleteDoc(invRef);
      try {
        await deleteDoc(costRef);
      } catch {
        // Ignore if cost doc did not exist
      }
      return;
    }

    const defCfg = deriveDefaultUnitConfig(product);
    const sellingUnit = existingInv?.sellingUnit ?? defCfg.sellingUnit;
    const baseUnit = getBaseUnitForSellingUnit(sellingUnit);
    const minAlertBase =
      typeof existingInv?.minAlertBaseQty === 'number'
        ? Math.max(0, Math.round(existingInv.minAlertBaseQty))
        : Math.max(0, Math.round(product.defaultMinAlert * defCfg.priceUnitBaseQty));

    const rawPrice = existingInv?.price ?? product.price;
    const isUnpriced = Boolean(existingInv?.priceUnavailable ?? product.priceUnavailable) || rawPrice <= 0;
    await setDoc(invRef, {
      productId: product.id,
      storeId: shopId,
      stockQty: 0,
      stockBaseQty: 0,
      price: isUnpriced ? 0 : rawPrice,
      ...(isUnpriced ? { priceUnavailable: true } : {}),
      available: false,
      minStockAlert: minAlertBase,
      minAlertBaseQty: minAlertBase,
      sellingUnit,
      baseUnit,
      priceUnitBaseQty: existingInv?.priceUnitBaseQty ?? defCfg.priceUnitBaseQty,
      minOrderBaseQty: existingInv?.minOrderBaseQty ?? defCfg.minOrderBaseQty,
      stepBaseQty: existingInv?.stepBaseQty ?? defCfg.stepBaseQty,
      deleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `shops/${shopId}/inventory/${product.id}`
    );
  }
}

/**
 * Restores a soft-deleted default catalog product for this shop.
 */
export async function restoreDeletedShopProduct(
  shopId: StoreId,
  productId: string,
  existingInv?: ShopInventoryRecord
): Promise<void> {
  const baseProd = PRODUCTS.find((p) => p.id === productId);
  if (!baseProd) return;
  const defCfg = deriveDefaultUnitConfig(baseProd);
  const defaultStock = Math.round(baseProd.defaultStockQty * defCfg.priceUnitBaseQty);
  const minAlert = Math.round(baseProd.defaultMinAlert * defCfg.priceUnitBaseQty);

  await upsertShopInventoryItem(shopId, {
    productId: baseProd.id,
    stockBaseQty: defaultStock,
    price: existingInv?.price && existingInv.price > 0 ? existingInv.price : baseProd.price,
    available: defaultStock > 0,
    minAlertBaseQty: existingInv?.minAlertBaseQty ?? minAlert,
    sellingUnit: existingInv?.sellingUnit ?? defCfg.sellingUnit,
    priceUnitBaseQty: existingInv?.priceUnitBaseQty ?? defCfg.priceUnitBaseQty,
    minOrderBaseQty: existingInv?.minOrderBaseQty ?? defCfg.minOrderBaseQty,
    stepBaseQty: existingInv?.stepBaseQty ?? defCfg.stepBaseQty,
    deleted: false,
  });
}

export async function upsertShopCostPrice(
  shopId: StoreId,
  productId: string,
  costPrice: number
): Promise<void> {
  const costRef = doc(db, 'shops', shopId, 'inventoryCosts', productId);
  try {
    await setDoc(costRef, {
      productId,
      storeId: shopId,
      costPrice: Math.max(0, Math.round(costPrice * 100) / 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `shops/${shopId}/inventoryCosts/${productId}`
    );
  }
}

export interface PlaceOrderParams {
  storeId: StoreId;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerWhatsapp?: string;
  customerWhatsappConsent?: boolean;
  customerAddress: string;
  fulfilmentMode: FulfilmentMode;
  paymentMethod: PaymentMethod;
  items: KiranaOrderItem[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  grandTotal: number;
}

/**
 * Places a real tracked single-shop order inside an atomic Firestore transaction.
 * - Verifies available canonical base-unit stock for every ordered item (blocks overselling).
 * - Decrements exact base-unit stock atomically on `shops/{storeId}/inventory/{productId}` if initialized.
 */
export async function placeTrackedOrder(
  params: PlaceOrderParams
): Promise<{ orderId: string; orderNumber: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your email and password to place and track your order.');
  }

  const cleanName = params.customerName.trim().slice(0, 100);
  const cleanPhone = params.customerPhone.trim().slice(0, 24);
  const cleanAddress = params.customerAddress.trim().slice(0, 240);
  if (!cleanName) {
    throw new Error('Please enter your name before placing an order.');
  }
  if (cleanPhone.length < 6) {
    throw new Error('Please enter a valid mobile number (at least 6 digits).');
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Please add at least one item to your basket.');
  }
  if (params.items.length > 100) {
    throw new Error('Maximum 100 distinct items can be placed in a single order.');
  }

  const safeSubtotal = Math.round(Math.max(0.01, Number(params.subtotal) || 0) * 100) / 100;
  const safeDiscount = Math.min(
    safeSubtotal,
    Math.round(Math.max(0, Number(params.discount) || 0) * 100) / 100
  );
  const safeDeliveryFee = Math.min(
    500,
    Math.round(Math.max(0, Number(params.deliveryFee) || 0) * 100) / 100
  );
  const safeGrandTotal =
    Math.round(Math.max(0, safeSubtotal - safeDiscount + safeDeliveryFee) * 100) / 100;

  const orderRef = doc(collection(db, 'orders'));
  const orderNumber = `KS-${Math.floor(1000 + Math.random() * 9000)}`;
  // Line-item count (keeps totalItems <= 500 even when base quantities are in grams/ml)
  const totalItems = Math.min(500, Math.max(1, Math.round(params.items.length)));

  try {
    await runTransaction(db, async (tx) => {
      // 1. Read all inventory documents first (Firestore requires all reads before writes)
      const invReads = await Promise.all(
        params.items.map(async (item) => {
          const ref = doc(db, 'shops', params.storeId, 'inventory', item.productId);
          const snap = await tx.get(ref);
          return { item, ref, snap };
        })
      );

      type DeductionWrite =
        | { kind: 'set'; ref: typeof invReads[number]['ref']; payload: Record<string, unknown> }
        | { kind: 'update'; ref: typeof invReads[number]['ref']; payload: Record<string, unknown> };

      const deductionWrites: DeductionWrite[] = [];

      for (const { item, ref, snap } of invReads) {
        const requestedQty = Math.max(1, Math.round(Number(item.quantity) || 0));
        const rawData = snap.exists() ? snap.data() : null;
        const isLegacyStub = Boolean(
          rawData &&
            !rawData.deleted &&
            !rawData.isCustom &&
            Number(rawData.price ?? 0) <= 0 &&
            !rawData.lastOrderId &&
            Number(rawData.stockBaseQty ?? rawData.stockQty ?? 0) === 0
        );

        if (!snap.exists() || isLegacyStub) {
          const baseProd = PRODUCTS.find((p) => p.id === item.productId);
          const unitCfg = baseProd
            ? deriveDefaultUnitConfig(baseProd)
            : {
                sellingUnit: 'pcs' as SellingUnit,
                baseUnit: item.baseUnit ?? 'pcs',
                priceUnitBaseQty: Math.max(1, Math.round(Number(item.priceUnitBaseQty ?? 1))),
                minOrderBaseQty: 1,
                stepBaseQty: 1,
              };
          const defaultStockBase = baseProd
            ? baseProd.initialStock[params.storeId]
              ? Math.round(baseProd.defaultStockQty * unitCfg.priceUnitBaseQty)
              : 0
            : 0;

          if (defaultStockBase < requestedQty) {
            const availLabel = formatBaseQty(defaultStockBase, unitCfg);
            throw new Error(
              `Only ${availLabel} of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }

          const nextBase = Math.max(0, Math.round(defaultStockBase - requestedQty));
          const minAlertBase = baseProd
            ? Math.max(0, Math.round(baseProd.defaultMinAlert * unitCfg.priceUnitBaseQty))
            : Math.max(1, Math.round(unitCfg.priceUnitBaseQty * 5));
          const resolvedPrice =
            baseProd && baseProd.price > 0
              ? baseProd.price
              : Math.max(1, Number(item.unitPrice) || 1);

          deductionWrites.push({
            kind: 'set',
            ref,
            payload: {
              productId: item.productId,
              storeId: params.storeId,
              stockQty: nextBase,
              stockBaseQty: nextBase,
              price: Math.round(resolvedPrice * 100) / 100,
              available: nextBase > 0,
              minStockAlert: minAlertBase,
              minAlertBaseQty: minAlertBase,
              sellingUnit: unitCfg.sellingUnit,
              baseUnit: unitCfg.baseUnit,
              priceUnitBaseQty: Math.max(1, Math.round(unitCfg.priceUnitBaseQty)),
              minOrderBaseQty: Math.max(1, Math.round(unitCfg.minOrderBaseQty)),
              stepBaseQty: Math.max(1, Math.round(unitCfg.stepBaseQty)),
              lastOrderId: orderRef.id,
              updatedAt: serverTimestamp(),
            },
          });
          continue;
        }

        const data = rawData!;
        if (data.deleted) {
          throw new Error(
            `Only 0 of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
          );
        }

        const hasBaseStock = typeof data.stockBaseQty === 'number';
        const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
        const needsPriceRepair = Number(data.price ?? 0) <= 0;
        const repairedPrice = needsPriceRepair
          ? Math.max(
              1,
              Math.round(
                ((PRODUCTS.find((p) => p.id === item.productId)?.price ||
                  item.unitPrice ||
                  1) *
                  100)
              ) / 100
            )
          : undefined;

        if (hasBaseStock) {
          const currentBase = Math.max(0, Math.round(Number(data.stockBaseQty ?? 0)));
          if (currentBase < requestedQty) {
            const availLabel = formatBaseQty(currentBase, {
              baseUnit: item.baseUnit ?? 'pcs',
              sellingUnit: (data.sellingUnit as SellingUnit) ?? 'pcs',
              customUnitLabel:
                typeof data.customUnitLabel === 'string'
                  ? data.customUnitLabel
                  : undefined,
            });
            throw new Error(
              `Only ${availLabel} of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }
          const nextBase = Math.max(0, Math.round(currentBase - requestedQty));
          deductionWrites.push({
            kind: 'update',
            ref,
            payload: {
              stockQty: nextBase,
              stockBaseQty: nextBase,
              available: nextBase > 0,
              lastOrderId: orderRef.id,
              ...(repairedPrice !== undefined
                ? { price: repairedPrice, priceUnavailable: false }
                : {}),
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          // Legacy doc fallback: stockQty stored in packs of priceUnitBaseQty
          const currentLegacyPacks = Math.max(0, Math.round(Number(data.stockQty ?? 0)));
          const requiredPacks = Math.max(1, Math.ceil(requestedQty / priceBasis));
          if (currentLegacyPacks < requiredPacks) {
            throw new Error(
              `Only ${Math.max(0, currentLegacyPacks)} unit(s) of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }
          const nextPacks = Math.max(0, Math.round(currentLegacyPacks - requiredPacks));
          deductionWrites.push({
            kind: 'update',
            ref,
            payload: {
              stockQty: nextPacks,
              available: nextPacks > 0,
              lastOrderId: orderRef.id,
              ...(repairedPrice !== undefined
                ? { price: repairedPrice, priceUnavailable: false }
                : {}),
              updatedAt: serverTimestamp(),
            },
          });
        }
      }

      // 2. Create the COD order document (Confirmed immediately with Payment Status: Pending)
      const paymentStatus: PaymentStatus = 'Pending';
      const orderPayload: Record<string, unknown> = {
        orderNumber,
        storeId: params.storeId,
        customerUid: user.uid,
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerAddress: cleanAddress,
        fulfilmentMode: params.fulfilmentMode,
        paymentMethod: 'COD' as PaymentMethod,
        paymentStatus,
        status: 'Order Confirmed' as OrderStatus,
        stockDeducted: true,
        items: params.items,
        totalItems,
        subtotal: safeSubtotal,
        discount: safeDiscount,
        deliveryFee: safeDeliveryFee,
        grandTotal: safeGrandTotal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const resolvedEmail = (params.customerEmail || user.email || '').trim().toLowerCase();
      if (resolvedEmail) {
        orderPayload.customerEmail = resolvedEmail.slice(0, 160);
      }
      if (params.customerWhatsapp && params.customerWhatsapp.trim()) {
        orderPayload.customerWhatsapp = params.customerWhatsapp.trim().slice(0, 24);
      }
      if (typeof params.customerWhatsappConsent === 'boolean') {
        orderPayload.customerWhatsappConsent = params.customerWhatsappConsent;
      }

      tx.set(orderRef, orderPayload);

      // 3. Atomically persist decremented inventory for every ordered item
      for (const write of deductionWrites) {
        if (write.kind === 'set') {
          tx.set(write.ref, write.payload);
        } else {
          tx.update(write.ref, write.payload);
        }
      }
    });

    return { orderId: orderRef.id, orderNumber };
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('currently in stock at')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `orders/${orderRef.id}`);
  }
}

export interface PlaceUpiQrOrderParams extends Omit<PlaceOrderParams, 'paymentMethod'> {
  orderNumber: string;
  paymentChannel: UpiChannel;
  merchantUpiId: string;
  utrNumber: string;
  paymentScreenshotUrl?: string;
  checkoutAttemptId?: string;
}

/**
 * Places a UPI QR Code order with customer-submitted UTR and optional screenshot proof.
 * - Atomically claims `/usedUtrs/{normalizedUtr}` so the same UTR can NEVER be submitted twice.
 * - Validates live shop inventory for all items before accepting the submission.
 * - Always saves with `paymentStatus: 'Awaiting Verification'`, `status: 'Awaiting Payment Verification'`,
 *   and `stockDeducted: false` (NEVER auto-approves; shop admin verifies manually).
 */
export async function placeUpiQrOrderWithUtr(
  params: PlaceUpiQrOrderParams
): Promise<{ orderId: string; orderNumber: string; utrNumber: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your account to submit UPI payment details.');
  }

  const cleanName = params.customerName.trim().slice(0, 100);
  const cleanPhone = params.customerPhone.trim().slice(0, 24);
  const cleanAddress = params.customerAddress.trim().slice(0, 240);
  if (!cleanName) {
    throw new Error('Please enter your name before placing an order.');
  }
  if (cleanPhone.length < 6) {
    throw new Error('Please enter a valid mobile number (at least 6 digits).');
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Please add at least one item to your basket.');
  }
  if (params.items.length > 100) {
    throw new Error('Maximum 100 distinct items can be placed in a single order.');
  }

  const normalizedUtr = params.utrNumber
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  if (!/^[A-Z0-9]{8,35}$/.test(normalizedUtr)) {
    throw new Error(
      'Please enter a valid UPI Transaction Reference Number (UTR) — typically 12 digits.'
    );
  }

  const safeSubtotal = Math.round(Math.max(0.01, Number(params.subtotal) || 0) * 100) / 100;
  const safeDiscount = Math.min(
    safeSubtotal,
    Math.round(Math.max(0, Number(params.discount) || 0) * 100) / 100
  );
  const safeDeliveryFee = Math.min(
    500,
    Math.round(Math.max(0, Number(params.deliveryFee) || 0) * 100) / 100
  );
  const safeGrandTotal =
    Math.round(Math.max(0, safeSubtotal - safeDiscount + safeDeliveryFee) * 100) / 100;

  const orderRef = doc(collection(db, 'orders'));
  const utrRef = doc(db, 'usedUtrs', normalizedUtr);
  const rawOrderNumber = params.orderNumber.trim().slice(0, 32);
  const orderNumber =
    rawOrderNumber.length >= 4
      ? rawOrderNumber
      : `KS-${Math.floor(100000 + Math.random() * 900000)}`;
  const totalItems = Math.min(500, Math.max(1, Math.round(params.items.length)));

  try {
    await runTransaction(db, async (tx) => {
      // 1. Check UTR uniqueness lock FIRST
      let utrAlreadyClaimed = false;
      try {
        const utrSnap = await tx.get(utrRef);
        utrAlreadyClaimed = utrSnap.exists();
      } catch (utrReadErr) {
        // Another user already owns this UTR document, so rules deny reading it
        const code =
          typeof utrReadErr === 'object' && utrReadErr !== null && 'code' in utrReadErr
            ? String((utrReadErr as { code?: unknown }).code ?? '')
            : '';
        if (code === 'permission-denied' || String(utrReadErr).includes('Missing or insufficient permissions')) {
          utrAlreadyClaimed = true;
        } else {
          throw utrReadErr;
        }
      }
      if (utrAlreadyClaimed) {
        throw new Error(
          'This UPI Transaction Reference Number (UTR) has already been submitted for another order. Please double-check your UTR.'
        );
      }

      // 2. Validate live inventory for all items in the basket
      const invReads = await Promise.all(
        params.items.map(async (item) => {
          const ref = doc(db, 'shops', params.storeId, 'inventory', item.productId);
          const snap = await tx.get(ref);
          return { item, snap };
        })
      );

      for (const { item, snap } of invReads) {
        const rawData = snap.exists() ? snap.data() : null;
        const isLegacyStub = Boolean(
          rawData &&
            !rawData.deleted &&
            !rawData.isCustom &&
            Number(rawData.price ?? 0) <= 0 &&
            !rawData.lastOrderId &&
            Number(rawData.stockBaseQty ?? rawData.stockQty ?? 0) === 0
        );

        if (!snap.exists() || isLegacyStub) {
          const baseProd = PRODUCTS.find((p) => p.id === item.productId);
          const unitCfg = baseProd
            ? deriveDefaultUnitConfig(baseProd)
            : {
                sellingUnit: 'pcs' as SellingUnit,
                baseUnit: item.baseUnit ?? 'pcs',
                priceUnitBaseQty: Math.max(1, Number(item.priceUnitBaseQty ?? 1)),
                minOrderBaseQty: 1,
                stepBaseQty: 1,
              };
          const defaultStockBase = baseProd
            ? baseProd.initialStock[params.storeId]
              ? Math.round(baseProd.defaultStockQty * unitCfg.priceUnitBaseQty)
              : 0
            : 0;
          if (defaultStockBase < item.quantity) {
            const availLabel = formatBaseQty(defaultStockBase, unitCfg);
            throw new Error(
              `Only ${availLabel} of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }
          continue;
        }

        const data = rawData!;
        if (data.deleted) {
          throw new Error(
            `Only 0 of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
          );
        }
        if (typeof data.stockBaseQty === 'number') {
          const currentBase = Number(data.stockBaseQty ?? 0);
          if (currentBase < item.quantity) {
            const availLabel = formatBaseQty(currentBase, {
              baseUnit: item.baseUnit ?? 'pcs',
              sellingUnit: (data.sellingUnit as SellingUnit) ?? 'pcs',
              customUnitLabel:
                typeof data.customUnitLabel === 'string'
                  ? data.customUnitLabel
                  : undefined,
            });
            throw new Error(
              `Only ${availLabel} of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const currentLegacyPacks = Number(data.stockQty ?? 0);
          const requiredPacks = Math.max(1, Math.ceil(item.quantity / priceBasis));
          if (currentLegacyPacks < requiredPacks) {
            throw new Error(
              `Only ${Math.max(0, currentLegacyPacks)} unit(s) of ${item.nameEn} currently in stock at ${STORE_MAP[params.storeId].nameEn}.`
            );
          }
        }
      }

      // 3. Create order strictly in Awaiting Verification state (never auto-approved)
      const orderPayload: Record<string, unknown> = {
        orderNumber,
        storeId: params.storeId,
        customerUid: user.uid,
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerAddress: cleanAddress,
        fulfilmentMode: params.fulfilmentMode,
        paymentMethod: 'UPI' as PaymentMethod,
        paymentChannel: params.paymentChannel,
        paymentStatus: 'Awaiting Verification' as PaymentStatus,
        merchantUpiId: params.merchantUpiId.trim().slice(0, 100),
        utrNumber: normalizedUtr,
        transactionId: normalizedUtr,
        status: 'Awaiting Payment Verification' as OrderStatus,
        stockDeducted: false,
        items: params.items,
        totalItems,
        subtotal: safeSubtotal,
        discount: safeDiscount,
        deliveryFee: safeDeliveryFee,
        grandTotal: safeGrandTotal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const resolvedEmail = (params.customerEmail || user.email || '').trim().toLowerCase();
      if (resolvedEmail) {
        orderPayload.customerEmail = resolvedEmail.slice(0, 160);
      }
      if (params.customerWhatsapp && params.customerWhatsapp.trim()) {
        orderPayload.customerWhatsapp = params.customerWhatsapp.trim().slice(0, 24);
      }
      if (typeof params.customerWhatsappConsent === 'boolean') {
        orderPayload.customerWhatsappConsent = params.customerWhatsappConsent;
      }
      if (
        params.paymentScreenshotUrl &&
        /^\/assets\/payment-proofs\/[a-zA-Z0-9_.-]+$/.test(params.paymentScreenshotUrl) &&
        params.paymentScreenshotUrl.length >= 10 &&
        params.paymentScreenshotUrl.length <= 200
      ) {
        orderPayload.paymentScreenshotUrl = params.paymentScreenshotUrl;
      }
      if (params.checkoutAttemptId && params.checkoutAttemptId.trim()) {
        orderPayload.checkoutAttemptId = params.checkoutAttemptId.trim().slice(0, 80);
      }

      tx.set(orderRef, orderPayload);

      // 4. Atomically write UTR uniqueness lock
      tx.set(utrRef, {
        utrKey: normalizedUtr,
        orderId: orderRef.id,
        storeId: params.storeId,
        customerUid: user.uid,
        status: 'submitted',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return { orderId: orderRef.id, orderNumber, utrNumber: normalizedUtr };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('currently in stock at') ||
        err.message.includes('already been submitted'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `orders/${orderRef.id}`);
  }
}

/**
 * Manually verifies a customer's UPI QR payment (strictly Shop Owner only).
 * Atomically transitions paymentStatus -> 'Payment Verified', status -> 'Order Confirmed',
 * records verification audit details, marks UTR lock as 'verified', and deducts inventory once.
 */
export async function verifyShopUpiPayment(
  order: KiranaOrder,
  adminUid: string,
  adminName: string,
  note?: string
): Promise<void> {
  const orderRef = doc(db, 'orders', order.id);
  const utrRef = order.utrNumber ? doc(db, 'usedUtrs', order.utrNumber) : null;

  try {
    await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order record not found.');
      }
      const orderData = orderSnap.data();
      if (
        orderData.paymentMethod !== 'UPI' ||
        orderData.paymentStatus !== 'Awaiting Verification' ||
        orderData.status !== 'Awaiting Payment Verification'
      ) {
        throw new Error('This UPI payment has already been processed.');
      }

      const utrSnap = utrRef ? await tx.get(utrRef) : null;

      const itemsToDeduct =
        Array.isArray(orderData.items) && orderData.items.length > 0
          ? (orderData.items as KiranaOrderItem[])
          : order.items;

      const invReads = !orderData.stockDeducted
        ? await Promise.all(
            itemsToDeduct.map(async (item) => {
              const ref = doc(db, 'shops', order.storeId, 'inventory', item.productId);
              const snap = await tx.get(ref);
              return { item, ref, snap };
            })
          )
        : [];

      // Validate and prepare inventory deduction writes
      type InvWrite =
        | { kind: 'set'; ref: (typeof invReads)[number]['ref']; payload: Record<string, unknown> }
        | { kind: 'update'; ref: (typeof invReads)[number]['ref']; payload: Record<string, unknown> };
      const invWrites: InvWrite[] = [];

      for (const { item, ref, snap } of invReads) {
        const rawData = snap.exists() ? snap.data() : null;
        const isLegacyStub = Boolean(
          rawData &&
            !rawData.deleted &&
            !rawData.isCustom &&
            Number(rawData.price ?? 0) <= 0 &&
            !rawData.lastOrderId &&
            Number(rawData.stockBaseQty ?? rawData.stockQty ?? 0) === 0
        );

        if (!snap.exists() || isLegacyStub) {
          const baseProd = PRODUCTS.find((p) => p.id === item.productId);
          if (!baseProd) continue;
          const unitCfg = deriveDefaultUnitConfig(baseProd);
          const initialBase = baseProd.initialStock[order.storeId]
            ? Math.round(baseProd.defaultStockQty * unitCfg.priceUnitBaseQty)
            : 0;
          const minAlertBase = Math.round(
            baseProd.defaultMinAlert * unitCfg.priceUnitBaseQty
          );
          const nextBase = Math.max(0, initialBase - item.quantity);
          invWrites.push({
            kind: 'set',
            ref,
            payload: {
              productId: baseProd.id,
              storeId: order.storeId,
              stockQty: nextBase,
              stockBaseQty: nextBase,
              price: Math.max(1, baseProd.price),
              available: nextBase > 0,
              minStockAlert: minAlertBase,
              minAlertBaseQty: minAlertBase,
              sellingUnit: unitCfg.sellingUnit,
              baseUnit: unitCfg.baseUnit,
              priceUnitBaseQty: unitCfg.priceUnitBaseQty,
              minOrderBaseQty: unitCfg.minOrderBaseQty,
              stepBaseQty: unitCfg.stepBaseQty,
              lastOrderId: order.id,
              updatedAt: serverTimestamp(),
            },
          });
          continue;
        }

        const data = rawData!;
        if (data.deleted) continue;

        if (typeof data.stockBaseQty === 'number') {
          const currentBase = Number(data.stockBaseQty ?? 0);
          const nextBase = Math.max(0, currentBase - item.quantity);
          invWrites.push({
            kind: 'update',
            ref,
            payload: {
              stockQty: nextBase,
              stockBaseQty: nextBase,
              available: nextBase > 0 ? Boolean(data.available) : false,
              lastOrderId: order.id,
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const nextPacks = Math.max(
            0,
            Number(data.stockQty ?? 0) -
              Math.max(1, Math.ceil(item.quantity / priceBasis))
          );
          invWrites.push({
            kind: 'update',
            ref,
            payload: {
              stockQty: nextPacks,
              available: nextPacks > 0 ? Boolean(data.available) : false,
              lastOrderId: order.id,
              updatedAt: serverTimestamp(),
            },
          });
        }
      }

      const cleanNote = (note ?? 'Payment received and verified in UPI app').trim().slice(0, 200);
      tx.update(orderRef, {
        paymentStatus: 'Payment Verified' as PaymentStatus,
        status: 'Order Confirmed' as OrderStatus,
        stockDeducted: true,
        paymentVerifiedAt: serverTimestamp(),
        verifiedByUid: adminUid.slice(0, 128),
        verifiedByName: (adminName.trim() || 'Shop Owner').slice(0, 100),
        verificationNote: cleanNote,
        updatedAt: serverTimestamp(),
      });

      if (utrRef && utrSnap?.exists() && utrSnap.data()?.status === 'submitted') {
        tx.update(utrRef, {
          status: 'verified',
          updatedAt: serverTimestamp(),
        });
      }

      for (const w of invWrites) {
        if (w.kind === 'set') tx.set(w.ref, w.payload);
        else tx.update(w.ref, w.payload);
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already been processed')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }
}

/**
 * Manually rejects a customer's UPI QR payment request (strictly Shop Owner only).
 * Sets `paymentStatus: 'Payment Rejected'`, `status: 'Payment Rejected'`, records admin details & reason,
 * and marks UTR lock as 'rejected' so it cannot be silently reused.
 */
export async function rejectShopUpiPayment(
  order: KiranaOrder,
  adminUid: string,
  adminName: string,
  reason: string
): Promise<void> {
  const orderRef = doc(db, 'orders', order.id);
  const utrRef = order.utrNumber ? doc(db, 'usedUtrs', order.utrNumber) : null;
  const cleanReason =
    reason.trim().slice(0, 200) ||
    'Payment not received or UTR did not match shop statement.';

  try {
    await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order record not found.');
      }
      const orderData = orderSnap.data();
      if (
        orderData.paymentMethod !== 'UPI' ||
        orderData.paymentStatus !== 'Awaiting Verification' ||
        orderData.status !== 'Awaiting Payment Verification'
      ) {
        throw new Error('This UPI payment has already been processed.');
      }

      const utrSnap = utrRef ? await tx.get(utrRef) : null;

      tx.update(orderRef, {
        paymentStatus: 'Payment Rejected' as PaymentStatus,
        status: 'Payment Rejected' as OrderStatus,
        stockDeducted: false,
        paymentVerifiedAt: serverTimestamp(),
        verifiedByUid: adminUid.slice(0, 128),
        verifiedByName: (adminName.trim() || 'Shop Owner').slice(0, 100),
        verificationNote: cleanReason,
        updatedAt: serverTimestamp(),
      });

      if (utrRef && utrSnap?.exists() && utrSnap.data()?.status === 'submitted') {
        tx.update(utrRef, {
          status: 'rejected',
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already been processed')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }
}

/**
 * Marks a Delivered COD order's cash payment as Collected ('Paid').
 */
export async function markCodOrderCashCollected(order: KiranaOrder): Promise<void> {
  const orderRef = doc(db, 'orders', order.id);
  try {
    await updateDoc(orderRef, {
      paymentStatus: 'Paid' as PaymentStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }
}

/**
 * Updates an order's lifecycle status or paymentStatus (strictly Shop Owner only).
 * Automatically restores exact canonical base-unit stock if Cancelled after deduction.
 */
export async function updateShopOrderStatus(
  order: KiranaOrder,
  nextStatus: OrderStatus,
  nextPaymentStatus: PaymentStatus
): Promise<void> {
  const orderRef = doc(db, 'orders', order.id);

  try {
    await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const orderData = orderSnap.data();
      const prevStatus = orderData.status as OrderStatus;
      const prevPaymentStatus = orderData.paymentStatus as PaymentStatus;

      // Allow marking COD cash collected even after status === 'Delivered'
      if (
        prevStatus === 'Delivered' &&
        nextStatus === 'Delivered' &&
        (orderData.paymentMethod === 'COD' ||
          orderData.paymentMethod === 'Cash on Delivery') &&
        prevPaymentStatus === 'Pending' &&
        nextPaymentStatus === 'Paid'
      ) {
        tx.update(orderRef, {
          paymentStatus: 'Paid' as PaymentStatus,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (
        prevStatus === 'Awaiting Payment Verification' ||
        prevPaymentStatus === 'Awaiting Verification'
      ) {
        throw new Error(
          'Please verify or reject this UPI payment in the UPI Payments tab first.'
        );
      }

      if (
        prevStatus === 'Completed' ||
        prevStatus === 'Delivered' ||
        prevStatus === 'Cancelled' ||
        prevStatus === 'Payment Rejected'
      ) {
        throw new Error(
          'Delivered, completed, rejected, or cancelled orders cannot be modified.'
        );
      }

      let stockDeducted = Boolean(orderData.stockDeducted);
      const shouldRestore = nextStatus === 'Cancelled' && stockDeducted;
      const shouldDeductNow =
        nextStatus !== 'Cancelled' &&
        nextStatus !== 'Payment Pending' &&
        nextStatus !== 'Payment Failed' &&
        nextStatus !== 'Payment Rejected' &&
        nextStatus !== 'Awaiting Payment Verification' &&
        nextStatus !== 'Order Placed' &&
        nextStatus !== 'New Order' &&
        nextStatus !== 'Pending' &&
        !stockDeducted;

      const invReads =
        shouldRestore || shouldDeductNow
          ? await Promise.all(
              order.items.map(async (item) => {
                const ref = doc(
                  db,
                  'shops',
                  order.storeId,
                  'inventory',
                  item.productId
                );
                const snap = await tx.get(ref);
                return { item, ref, snap };
              })
            )
          : [];

      if (shouldRestore) {
        for (const { item, ref, snap } of invReads) {
          if (!snap.exists()) continue;
          const data = snap.data();
          if (typeof data.stockBaseQty === 'number') {
            const restored = Number(data.stockBaseQty ?? 0) + item.quantity;
            tx.update(ref, {
              stockQty: restored,
              stockBaseQty: restored,
              available: restored > 0,
              updatedAt: serverTimestamp(),
            });
          } else {
            const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
            const restoredPacks =
              Number(data.stockQty ?? 0) +
              Math.max(1, Math.ceil(item.quantity / priceBasis));
            tx.update(ref, {
              stockQty: restoredPacks,
              available: restoredPacks > 0,
              updatedAt: serverTimestamp(),
            });
          }
        }
        stockDeducted = false;
      } else if (shouldDeductNow) {
        for (const { item, ref, snap } of invReads) {
          if (!snap.exists()) {
            const baseProd = PRODUCTS.find((p) => p.id === item.productId);
            if (!baseProd) continue;
            const unitCfg = deriveDefaultUnitConfig(baseProd);
            const initialBase = baseProd.initialStock[order.storeId]
              ? Math.round(baseProd.defaultStockQty * unitCfg.priceUnitBaseQty)
              : 0;
            const minAlertBase = Math.round(
              baseProd.defaultMinAlert * unitCfg.priceUnitBaseQty
            );
            const nextBase = Math.max(0, initialBase - item.quantity);
            tx.set(ref, {
              productId: baseProd.id,
              storeId: order.storeId,
              stockQty: nextBase,
              stockBaseQty: nextBase,
              price: Math.max(1, baseProd.price),
              available: nextBase > 0,
              minStockAlert: minAlertBase,
              minAlertBaseQty: minAlertBase,
              sellingUnit: unitCfg.sellingUnit,
              baseUnit: unitCfg.baseUnit,
              priceUnitBaseQty: unitCfg.priceUnitBaseQty,
              minOrderBaseQty: unitCfg.minOrderBaseQty,
              stepBaseQty: unitCfg.stepBaseQty,
              updatedAt: serverTimestamp(),
            });
            continue;
          }
          const data = snap.data();
          if (typeof data.stockBaseQty === 'number') {
            const nextBase = Math.max(0, Number(data.stockBaseQty ?? 0) - item.quantity);
            tx.update(ref, {
              stockQty: nextBase,
              stockBaseQty: nextBase,
              available: nextBase > 0 ? Boolean(data.available) : false,
              updatedAt: serverTimestamp(),
            });
          } else {
            const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
            const nextPacks = Math.max(
              0,
              Number(data.stockQty ?? 0) -
                Math.max(1, Math.ceil(item.quantity / priceBasis))
            );
            tx.update(ref, {
              stockQty: nextPacks,
              available: nextPacks > 0 ? Boolean(data.available) : false,
              updatedAt: serverTimestamp(),
            });
          }
        }
        stockDeducted = true;
      }

      tx.update(orderRef, {
        status: nextStatus,
        paymentStatus: nextPaymentStatus,
        stockDeducted,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }
}

/**
 * Merges the base 65-item verified catalog with a shop's persisted Firestore inventory
 * (including any shop-owner-added custom products, price/detail edits, deleted exclusions, and live stock counts).
 */
export function buildShopCatalog(
  storeId: StoreId,
  shopInventory: Record<string, ShopInventoryRecord>
): Product[] {
  const baseWithOverrides = PRODUCTS.filter(
    (p) => !shopInventory[p.id]?.deleted
  ).map((p) => {
    const inv = shopInventory[p.id];
    if (!inv) return p;
    const resolvedPrice = inv.price > 0 ? inv.price : p.price;
    const priceUnavailable = resolvedPrice <= 0;
    const invImage = inv.image?.trim();
    const safeImage =
      invImage && !invImage.startsWith('/assets/products/pdf_')
        ? invImage
        : p.image;
    const normalizedInvCategory = inv.category
      ? normalizeCategoryName(inv.category)
      : undefined;
    const resolvedCategory =
      p.category === 'Needs Classification' &&
      (!inv.category ||
        inv.category === 'Pooja & Staples' ||
        inv.category === 'Soft Drinks & Beverages')
        ? p.category
        : p.id === 'appala-papad' && inv.category === 'Pooja & Staples'
          ? p.category
          : normalizedInvCategory || p.category;
    return {
      ...p,
      nameEn: inv.nameEn?.trim() || p.nameEn,
      nameKn: inv.nameKn?.trim() || p.nameKn,
      nameHi: inv.nameHi?.trim() || p.nameHi,
      brandName: inv.brandName !== undefined ? inv.brandName.trim() : p.brandName,
      category: resolvedCategory,
      subcategory: inv.subcategory !== undefined ? inv.subcategory.trim() : p.subcategory,
      packageSize: inv.packageSize !== undefined ? inv.packageSize.trim() : p.packageSize,
      image: safeImage,
      imageFormat: inv.imageFormat ?? p.imageFormat,
      price: resolvedPrice,
      priceUnavailable,
      needsReview:
        typeof inv.needsReview === 'boolean' ? inv.needsReview : p.needsReview,
      needsManualVerification:
        inv.needsReview === false
          ? false
          : p.needsManualVerification,
      sourcePdfHash: inv.sourcePdfHash ?? p.sourcePdfHash,
      createdAtMs: inv.createdAtMs ?? p.createdAtMs,
    };
  });

  const customProducts: Product[] = [];
  for (const inv of Object.values(shopInventory)) {
    if (!inv.isCustom || inv.deleted) continue;
    if (PRODUCTS.some((p) => p.id === inv.productId)) continue;
    const nameEn = inv.nameEn || 'Shop Item';
    const nameKn = inv.nameKn || nameEn;
    const nameHi = inv.nameHi || nameEn;
    const brandName = inv.brandName?.trim() || undefined;
    const subcategory = inv.subcategory?.trim() || undefined;
    const packageSize = inv.packageSize?.trim() || undefined;
    const isUnpriced = Boolean(inv.priceUnavailable) || inv.price <= 0;
    const keywordSet = new Set(
      [
        nameEn.toLowerCase(),
        nameKn.toLowerCase(),
        nameHi.toLowerCase(),
        brandName?.toLowerCase() ?? '',
        subcategory?.toLowerCase() ?? '',
        packageSize?.toLowerCase() ?? '',
      ].filter(Boolean)
    );
    customProducts.push({
      id: inv.productId,
      nameEn,
      nameKn,
      nameHi,
      brandName,
      category: normalizeCategoryName(inv.category),
      subcategory,
      packageSize,
      unitEn: inv.unitEn || packageSize || '1 pack',
      unitKn: inv.unitKn || inv.unitEn || packageSize || '1 ಪ್ಯಾಕ್',
      price: isUnpriced ? 0 : inv.price,
      priceUnavailable: isUnpriced,
      needsReview: inv.needsReview,
      sourcePdfHash: inv.sourcePdfHash,
      createdAtMs: inv.createdAtMs ?? inv.updatedAtMs,
      image:
        inv.image && !inv.image.startsWith('/assets/products/pdf_')
          ? inv.image
          : '/assets/products/p05.jpg',
      imageFormat: inv.imageFormat || 'jpg',
      baseIdentity:
        inv.baseIdentity || nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      identityTerms: Array.from(keywordSet),
      keywords: Array.from(keywordSet),
      initialStock: {
        'malgudi-angadi': storeId === 'malgudi-angadi' ? inv.available : false,
        'akki-bele-house': storeId === 'akki-bele-house' ? inv.available : false,
        'sakkare-spice': storeId === 'sakkare-spice' ? inv.available : false,
        'chitha-express': storeId === 'chitha-express' ? inv.available : false,
      },
      defaultStockQty: inv.stockQty,
      defaultMinAlert: inv.minStockAlert,
      isCustom: true,
    });
  }

  return [...customProducts, ...baseWithOverrides];
}

export interface ExtractedPdfCatalogProduct {
  id: string;
  productName: string;
  brandName: string;
  productType: string;
  category: string;
  subcategory: string;
  packageSize: string;
  price: number | null;
  priceUnavailable: boolean;
  confidence: number;
  needsReview: boolean;
  notes?: string;
  image: string;
  imageFormat: 'jpg';
  sourcePdfHash: string;
  pageNumber: number;
}

export interface PdfImportSummary {
  totalExtracted: number;
  addedCount: number;
  skippedDuplicateCount: number;
  needsReviewCount: number;
  unpricedCount: number;
  addedIds: string[];
}

function inferUnitConfigFromPackageSize(
  packageSize: string,
  productType: string
): {
  sellingUnit: SellingUnit;
  baseUnit: BaseUnit;
  priceUnitBaseQty: number;
  minOrderBaseQty: number;
  stepBaseQty: number;
  stockBaseQty: number;
  minAlertBaseQty: number;
  unitEn: string;
  unitKn: string;
} {
  const clean = packageSize.trim();
  const m = clean.match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|l|ltr|litre|ml|pcs|pc|pkt|pack)\b/i);
  if (m) {
    const num = parseFloat(m[1]);
    const unitRaw = m[2].toLowerCase();
    if (Number.isFinite(num) && num > 0) {
      if (unitRaw === 'kg') {
        const baseG = Math.max(50, Math.round(num * 1000));
        return {
          sellingUnit: 'kg',
          baseUnit: 'g',
          priceUnitBaseQty: baseG,
          minOrderBaseQty: baseG,
          stepBaseQty: baseG,
          stockBaseQty: Math.min(1000000, baseG * 15),
          minAlertBaseQty: Math.min(100000, baseG * 3),
          unitEn: clean.slice(0, 40),
          unitKn: clean.slice(0, 40),
        };
      }
      if (unitRaw === 'g' || unitRaw === 'gm' || unitRaw === 'gms') {
        const baseG = Math.max(10, Math.round(num));
        return {
          sellingUnit: 'g',
          baseUnit: 'g',
          priceUnitBaseQty: baseG,
          minOrderBaseQty: baseG,
          stepBaseQty: baseG,
          stockBaseQty: Math.min(1000000, baseG * 15),
          minAlertBaseQty: Math.min(100000, baseG * 3),
          unitEn: clean.slice(0, 40),
          unitKn: clean.slice(0, 40),
        };
      }
      if (unitRaw === 'l' || unitRaw === 'ltr' || unitRaw === 'litre') {
        const baseMl = Math.max(100, Math.round(num * 1000));
        return {
          sellingUnit: 'L',
          baseUnit: 'ml',
          priceUnitBaseQty: baseMl,
          minOrderBaseQty: baseMl,
          stepBaseQty: baseMl,
          stockBaseQty: Math.min(1000000, baseMl * 15),
          minAlertBaseQty: Math.min(100000, baseMl * 3),
          unitEn: clean.slice(0, 40),
          unitKn: clean.slice(0, 40),
        };
      }
      if (unitRaw === 'ml') {
        const baseMl = Math.max(10, Math.round(num));
        return {
          sellingUnit: 'ml',
          baseUnit: 'ml',
          priceUnitBaseQty: baseMl,
          minOrderBaseQty: baseMl,
          stepBaseQty: baseMl,
          stockBaseQty: Math.min(1000000, baseMl * 15),
          minAlertBaseQty: Math.min(100000, baseMl * 3),
          unitEn: clean.slice(0, 40),
          unitKn: clean.slice(0, 40),
        };
      }
    }
  }

  const isBottleOrTub = /bottle|jar|tub|can|bar|box/i.test(productType);
  const unitLabel = clean || (isBottleOrTub ? '1 pc' : '1 pack');
  return {
    sellingUnit: isBottleOrTub ? 'pcs' : 'pkt',
    baseUnit: 'pcs',
    priceUnitBaseQty: 1,
    minOrderBaseQty: 1,
    stepBaseQty: 1,
    stockBaseQty: 15,
    minAlertBaseQty: 3,
    unitEn: unitLabel.slice(0, 40),
    unitKn: unitLabel.slice(0, 40),
  };
}

/**
 * Persists extracted PDF catalog products into /shops/{shopId}/inventory/{productId}
 * while preventing duplicate entries when the same PDF is uploaded more than once.
 */
export async function importPdfCatalogItemsToShop(
  shopId: StoreId,
  extractedItems: ExtractedPdfCatalogProduct[],
  existingInventory: Record<string, ShopInventoryRecord>,
  existingCatalog: Product[]
): Promise<PdfImportSummary> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your shop owner account first.');
  }

  const normalizeKey = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const existingIds = new Set<string>();
  const existingPdfKeys = new Set<string>();
  const existingBrandProductKeys = new Set<string>();

  for (const prod of existingCatalog) {
    existingIds.add(prod.id);
    const inv = existingInventory[prod.id];
    const hash = inv?.sourcePdfHash || prod.sourcePdfHash || '';
    const baseKey = normalizeKey(inv?.baseIdentity || prod.baseIdentity || prod.nameEn);
    const nameKey = normalizeKey(prod.nameEn);
    const brandKey = normalizeKey(inv?.brandName ?? prod.brandName ?? '');
    if (hash) {
      if (baseKey) existingPdfKeys.add(`${hash}::${baseKey}`);
      if (nameKey) existingPdfKeys.add(`${hash}::${nameKey}`);
    }
    if (nameKey) {
      existingBrandProductKeys.add(`${brandKey}::${nameKey}`);
    }
  }

  for (const inv of Object.values(existingInventory)) {
    if (inv.deleted) continue;
    existingIds.add(inv.productId);
    const hash = inv.sourcePdfHash || '';
    const baseKey = normalizeKey(inv.baseIdentity || inv.nameEn || inv.productId);
    const nameKey = normalizeKey(inv.nameEn || '');
    const brandKey = normalizeKey(inv.brandName || '');
    if (hash) {
      if (baseKey) existingPdfKeys.add(`${hash}::${baseKey}`);
      if (nameKey) existingPdfKeys.add(`${hash}::${nameKey}`);
    }
    if (nameKey) {
      existingBrandProductKeys.add(`${brandKey}::${nameKey}`);
    }
  }

  const seenInThisUpload = new Set<string>();
  const itemsToWrite: ExtractedPdfCatalogProduct[] = [];
  let skippedDuplicateCount = 0;

  for (const item of extractedItems) {
    const cleanName = item.productName.trim();
    if (!cleanName) continue;

    const cleanBrand = item.brandName.trim();
    const baseIdentity = normalizeKey(`${cleanBrand} ${cleanName}`).slice(0, 58) || normalizeKey(item.id).slice(0, 58);
    const nameKey = normalizeKey(cleanName);
    const brandKey = normalizeKey(cleanBrand);
    const pdfBaseKey = `${item.sourcePdfHash}::${baseIdentity}`;
    const pdfNameKey = `${item.sourcePdfHash}::${nameKey}`;
    const brandNameKey = `${brandKey}::${nameKey}`;

    const isDuplicate =
      (existingIds.has(item.id) && !existingInventory[item.id]?.deleted) ||
      existingPdfKeys.has(pdfBaseKey) ||
      existingPdfKeys.has(pdfNameKey) ||
      (brandNameKey !== '::' && existingBrandProductKeys.has(brandNameKey)) ||
      seenInThisUpload.has(pdfBaseKey) ||
      seenInThisUpload.has(brandNameKey);

    if (isDuplicate) {
      skippedDuplicateCount += 1;
      continue;
    }

    existingIds.add(item.id);
    existingPdfKeys.add(pdfBaseKey);
    existingPdfKeys.add(pdfNameKey);
    existingBrandProductKeys.add(brandNameKey);
    seenInThisUpload.add(pdfBaseKey);
    seenInThisUpload.add(brandNameKey);
    itemsToWrite.push(item);
  }

  let needsReviewCount = 0;
  let unpricedCount = 0;
  const addedIds: string[] = [];
  const nowMs = Date.now();

  const CHUNK_SIZE = 350;
  try {
    for (let offset = 0; offset < itemsToWrite.length; offset += CHUNK_SIZE) {
      const chunk = itemsToWrite.slice(offset, offset + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const item of chunk) {
        const cleanName = item.productName.trim().slice(0, 120);
        const cleanBrand = item.brandName.trim().slice(0, 100);
        const cleanSubcat = item.subcategory.trim().slice(0, 80);
        const cleanSize = item.packageSize.trim().slice(0, 40);
        const cleanCategory = (item.category.trim() || 'Other Grocery Products').slice(0, 80);
        const baseIdentity =
          normalizeKey(`${cleanBrand} ${cleanName}`).slice(0, 58) ||
          normalizeKey(item.id).slice(0, 58) ||
          'pdf-item';

        const unitCfg = inferUnitConfigFromPackageSize(cleanSize, item.productType);
        const hasValidPrice =
          typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0;
        const safePrice = hasValidPrice
          ? Math.min(100000, Math.round(item.price! * 100) / 100)
          : 0;
        const isUnpriced = !hasValidPrice;
        const flaggedForReview =
          Boolean(item.needsReview) || cleanCategory === 'Needs Review';

        if (flaggedForReview) needsReviewCount += 1;
        if (isUnpriced) unpricedCount += 1;

        const safeProductId = item.id
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80);

        const invRef = doc(db, 'shops', shopId, 'inventory', safeProductId);
        const docData: Record<string, unknown> = {
          productId: safeProductId,
          storeId: shopId,
          stockQty: unitCfg.stockBaseQty,
          stockBaseQty: unitCfg.stockBaseQty,
          price: safePrice,
          priceUnavailable: isUnpriced,
          available: true,
          minStockAlert: unitCfg.minAlertBaseQty,
          minAlertBaseQty: unitCfg.minAlertBaseQty,
          sellingUnit: unitCfg.sellingUnit,
          baseUnit: unitCfg.baseUnit,
          priceUnitBaseQty: unitCfg.priceUnitBaseQty,
          minOrderBaseQty: unitCfg.minOrderBaseQty,
          stepBaseQty: unitCfg.stepBaseQty,
          isCustom: true,
          deleted: false,
          nameEn: cleanName,
          nameKn: cleanName,
          nameHi: cleanName,
          category: cleanCategory,
          unitEn: unitCfg.unitEn,
          unitKn: unitCfg.unitKn,
          image: (item.image || '/assets/products/p05.jpg').slice(0, 300),
          imageFormat: 'jpg',
          needsReview: flaggedForReview,
          sourcePdfHash: item.sourcePdfHash.slice(0, 64),
          createdAtMs: nowMs,
          baseIdentity,
          updatedAt: serverTimestamp(),
        };

        if (cleanBrand) docData.brandName = cleanBrand;
        if (cleanSubcat) docData.subcategory = cleanSubcat;
        if (cleanSize) docData.packageSize = cleanSize;

        batch.set(invRef, docData);
        addedIds.push(safeProductId);
      }

      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${shopId}/inventory`);
  }

  return {
    totalExtracted: extractedItems.length,
    addedCount: addedIds.length,
    skippedDuplicateCount,
    needsReviewCount,
    unpricedCount,
    addedIds,
  };
}


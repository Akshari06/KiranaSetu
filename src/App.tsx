import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Store,
  X,
} from 'lucide-react';
import {
  buildInitialStockMatrix,
  isCustomerVisibleProduct,
  Product,
  ProductCategory,
  PRODUCTS,
  StockMatrix,
} from './data/products';
import {
  checkShopDeliveryAvailability,
  computeDistanceKm,
  FulfilmentMode,
  STORE_MAP,
  STORES,
  StoreId,
} from './data/stores';
import {
  AppView,
  AuthSession,
  CartItem,
  CustomerProfile,
  KiranaOrder,
  Language,
  PlacedOrder,
  ProductUnitConfig,
  SavedAddress,
  ShopInventoryRecord,
  ShopOwnershipDoc,
  ShopProductCostRecord,
  ShopServiceability,
  UserAccount,
  UserLocation,
} from './types';
import { auth, signOutUser, testFirestoreConnection } from './firebase';
import {
  bindOwnerShopIdOnce,
  buildShopCatalog,
  getCustomerProfileDoc,
  getOwnerShopByUidOnce,
  getUserAccountDoc,
  LiveShopStatusUpdate,
  subscribeAllShopsInventory,
  subscribeCustomerAddresses,
  subscribeCustomerOrders,
  subscribeLiveShopStatusStream,
  subscribeShopCosts,
  subscribeShopOrders,
  subscribeShopOwnerships,
  subscribeSingleShopInventory,
  subscribeSingleShopOwnership,
} from './services/kiranaDb';
import { detectCurrentGpsPosition } from './services/locationService';
import { searchProductsByIdentity } from './utils/productSearch';
import {
  clearUrlShopOverride,
  inspectUrlForShopOverride,
  isUrlShopAccessForbidden,
  UrlShopTamperResult,
} from './utils/shopIsolation';
import {
  computeLinePrice,
  formatBaseQty,
  isLegacyUnpricedStub,
  resolveMinAlertBaseQty,
  resolveStockBaseQty,
  resolveUnitConfig,
  snapToValidStep,
} from './utils/unitMath';
import { LoginPage } from './components/LoginPage';
import { CustomerProfileModal } from './components/CustomerProfileModal';
import { Navbar } from './components/Navbar';
import { StorefrontGrid } from './components/StorefrontGrid';
import { DEFAULT_MAP_CENTER, NearbyShopsMap } from './components/NearbyShopsMap';
import { LocationSelectorModal } from './components/LocationSelectorModal';
import { CourtyardBanner } from './components/CourtyardBanner';
import { ProductGrid } from './components/ProductGrid';
import { ChithaModal } from './components/ChithaModal';
import { BasketBarAndDrawer } from './components/BasketBarAndDrawer';
import { ShopOwnerPortal } from './components/ShopOwnerPortal';
import { CustomerOrdersModal } from './components/CustomerOrdersModal';

const STORAGE_KEY = 'kiranasetu_state_v4';
const GOOGLE_MAPS_API_KEY = (
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? ''
).trim();

interface PersistedState {
  lang: Language;
  activeStoreId: StoreId;
  cartStoreId: StoreId;
  fulfilmentMode: FulfilmentMode;
  cart: CartItem[];
}

function loadInitialState(): PersistedState {
  const defaults: PersistedState = {
    lang: 'en',
    activeStoreId: 'malgudi-angadi',
    cartStoreId: 'malgudi-angadi',
    fulfilmentMode: 'self-pickup',
    cart: [],
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const activeStoreId =
      parsed.activeStoreId && STORE_MAP[parsed.activeStoreId]
        ? parsed.activeStoreId
        : defaults.activeStoreId;
    const cartStoreId =
      parsed.cartStoreId && STORE_MAP[parsed.cartStoreId]
        ? parsed.cartStoreId
        : activeStoreId;
    return {
      lang: parsed.lang === 'kn' ? 'kn' : 'en',
      activeStoreId,
      cartStoreId,
      fulfilmentMode:
        parsed.fulfilmentMode === 'shop-delivery'
          ? 'shop-delivery'
          : 'self-pickup',
      cart: Array.isArray(parsed.cart)
        ? parsed.cart.filter(
            (c): c is CartItem =>
              typeof c?.productId === 'string' &&
              typeof c?.quantity === 'number' &&
              c.quantity > 0
          )
        : [],
    };
  } catch {
    return defaults;
  }
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);

  // Role-Isolated Email/Password Session (auto-restored from Firebase Auth + /users/{uid})
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authInitializing, setAuthInitializing] = useState(true);
  const authSessionUidRef = useRef<string | null>(null);

  // Top-level Google Maps Platform demo-key quota notice listener
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const [lang, setLang] = useState<Language>(initial.lang);
  const [view, setView] = useState<AppView>('shops');
  const [activeStoreId, setActiveStoreId] = useState<StoreId>(
    initial.activeStoreId
  );
  const [cartStoreId, setCartStoreId] = useState<StoreId>(initial.cartStoreId);
  const [fulfilmentMode, setFulfilmentMode] = useState<FulfilmentMode>(
    initial.fulfilmentMode
  );
  const [cart, setCart] = useState<CartItem[]>(initial.cart);

  // Firebase Auth & Real-Time Firestore State
  const [user, setUser] = useState<User | null>(null);
  const [shopOwnerships, setShopOwnerships] = useState<
    Partial<Record<StoreId, ShopOwnershipDoc>>
  >({});
  const liveStatusOverridesRef = useRef<
    Partial<Record<StoreId, LiveShopStatusUpdate>>
  >({});
  const [allShopsInventory, setAllShopsInventory] = useState<
    Record<StoreId, Record<string, ShopInventoryRecord>>
  >({
    'malgudi-angadi': {},
    'akki-bele-house': {},
    'sakkare-spice': {},
    'chitha-express': {},
  });
  const [ownedShopDoc, setOwnedShopDoc] = useState<ShopOwnershipDoc | null>(null);
  const [ownedShopInventory, setOwnedShopInventory] = useState<
    Record<string, ShopInventoryRecord>
  >({});
  const [resolvedLegacyShopId, setResolvedLegacyShopId] = useState<
    StoreId | null
  >(null);
  const [urlTamperState, setUrlTamperState] = useState<UrlShopTamperResult>(() =>
    inspectUrlForShopOverride()
  );
  const [serverAccessDenied, setServerAccessDenied] = useState<{
    requestedShopRaw: string;
  } | null>(null);
  const [ownedShopCosts, setOwnedShopCosts] = useState<
    Record<string, ShopProductCostRecord>
  >({});
  const [ownedShopOrders, setOwnedShopOrders] = useState<KiranaOrder[]>([]);
  const [customerOrders, setCustomerOrders] = useState<KiranaOrder[]>([]);
  const [suspendingAuthListeners, setSuspendingAuthListeners] = useState(false);

  // Desired out-of-stock item IDs for single-shop whole-basket recommendation
  const [desiredUnavailableIds, setDesiredUnavailableIds] = useState<string[]>(
    []
  );

  // Live customer geolocation & saved addresses state for OpenStreetMap & real distances
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [locationPickerInitialCoords, setLocationPickerInitialCoords] =
    useState<UserLocation | null>(null);
  const [locationPromptDismissed, setLocationPromptDismissed] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<
    'All' | ProductCategory
  >('All');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [selectedBrand, setSelectedBrand] = useState<string>('All');
  const [priceSort, setPriceSort] = useState<
    'default' | 'price-asc' | 'price-desc'
  >('default');
  const [isCustomerOrdersOpen, setIsCustomerOrdersOpen] = useState(false);
  const [isChithaOpen, setIsChithaOpen] = useState(false);
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState('');
  const [isBasketOpen, setIsBasketOpen] = useState(false);
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Keep ref in sync with active auth session UID
  useEffect(() => {
    authSessionUidRef.current = authSession?.account.uid ?? null;
  }, [authSession]);

  // Verify Firestore connectivity & subscribe to Auth, shop ownerships, and live public inventories
  useEffect(() => {
    void testFirestoreConnection();
    let mounted = true;

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (!mounted) return;
      setUser(u);

      if (!u) {
        authSessionUidRef.current = null;
        setAuthSession(null);
        setAuthInitializing(false);
        return;
      }

      // If LoginPage already verified role & populated authSession for this user, skip redundant lookup
      if (authSessionUidRef.current === u.uid) {
        setAuthInitializing(false);
        return;
      }

      // Auto-restore existing session on page refresh ONLY if /users/{uid} exists
      try {
        const account = await getUserAccountDoc(u.uid);
        if (!mounted) return;
        if (!account) {
          // User may be in the middle of LoginPage registration or role verification; let LoginPage handle it
          setAuthInitializing(false);
          return;
        }

        let customerProfile: CustomerProfile | undefined;
        if (account.role === 'customer') {
          const existingCust = await getCustomerProfileDoc();
          if (!mounted) return;
          customerProfile = existingCust ?? {
            customerId: u.uid,
            email: account.email || u.email || '',
            name: account.name || u.displayName || 'Customer',
            mobile: account.phone ?? '',
            address: account.address ?? '',
          };
        }

        authSessionUidRef.current = u.uid;
        setAuthSession({
          role: account.role,
          account,
          customer: customerProfile,
        });
      } catch (err) {
        console.error('Could not restore user session:', err);
      } finally {
        if (mounted) {
          setAuthInitializing(false);
        }
      }
    });

    return () => {
      mounted = false;
      unsubAuth();
    };
  }, []);

  // Track URL/hash changes to immediately block shop-ID URL manipulation by logged-in owners
  useEffect(() => {
    const syncUrlTamper = () => setUrlTamperState(inspectUrlForShopOverride());
    syncUrlTamper();
    window.addEventListener('popstate', syncUrlTamper);
    window.addEventListener('hashchange', syncUrlTamper);
    return () => {
      window.removeEventListener('popstate', syncUrlTamper);
      window.removeEventListener('hashchange', syncUrlTamper);
    };
  }, []);

  // Resolve legacy owner accounts that do not yet have /users/{uid}.shopId stored
  useEffect(() => {
    if (!user || authSession?.role !== 'owner') {
      setResolvedLegacyShopId(null);
      setServerAccessDenied(null);
      return;
    }
    if (authSession.account.shopId) {
      setResolvedLegacyShopId(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      const sid = await getOwnerShopByUidOnce(user.uid);
      if (cancelled || !sid) return;
      setResolvedLegacyShopId(sid);
      try {
        await bindOwnerShopIdOnce(user.uid, sid);
        if (cancelled) return;
        setAuthSession((prev) =>
          prev && prev.role === 'owner'
            ? {
                ...prev,
                account: { ...prev.account, shopId: sid },
              }
            : prev
        );
      } catch {
        // Non-fatal: resolvedLegacyShopId still binds session to this shop
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, authSession?.role, authSession?.account.shopId]);

  // Determine the ONE shop strictly owned by the signed-in owner (server-enforced isolation)
  const ownedShopId = useMemo<StoreId | null>(() => {
    if (!user || authSession?.role !== 'owner') return null;
    return authSession.account.shopId ?? resolvedLegacyShopId ?? null;
  }, [
    user,
    authSession?.role,
    authSession?.account.shopId,
    resolvedLegacyShopId,
  ]);

  const urlAccessForbidden = useMemo<{ requestedShopRaw: string } | null>(() => {
    if (authSession?.role !== 'owner') return null;
    if (serverAccessDenied) return serverAccessDenied;
    if (isUrlShopAccessForbidden(ownedShopId, urlTamperState)) {
      return {
        requestedShopRaw:
          urlTamperState.requestedShopRaw ?? 'unauthorized-shop',
      };
    }
    return null;
  }, [authSession?.role, serverAccessDenied, ownedShopId, urlTamperState]);

  // Verify shop ownership server-side (returns 403 Forbidden on unauthorized/tampered shop IDs)
  useEffect(() => {
    if (
      authInitializing ||
      !user ||
      suspendingAuthListeners ||
      authSession?.role !== 'owner'
    ) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const idToken = await user.getIdToken();
        if (cancelled) return;

        if (
          urlTamperState.hasShopParam &&
          isUrlShopAccessForbidden(ownedShopId, urlTamperState)
        ) {
          const requestedRaw =
            urlTamperState.requestedShopRaw ?? 'unauthorized-shop';
          await fetch(
            `/api/owner/shops/${encodeURIComponent(requestedRaw)}/access`,
            {
              headers: { Authorization: `Bearer ${idToken}` },
            }
          ).catch(() => null);
          return;
        }

        if (!ownedShopId) return;

        const resp = await fetch(
          `/api/owner/session?shopId=${encodeURIComponent(ownedShopId)}`,
          {
            headers: { Authorization: `Bearer ${idToken}` },
          }
        );
        if (cancelled) return;

        if (resp.status === 403) {
          setServerAccessDenied({ requestedShopRaw: ownedShopId });
        } else if (resp.ok) {
          setServerAccessDenied(null);
        }
      } catch {
        // Network error handled silently; Firestore rules still enforce isolation on DB ops
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authInitializing,
    user,
    suspendingAuthListeners,
    authSession?.role,
    ownedShopId,
    urlTamperState,
  ]);

  // Subscribe strictly by role:
  // - Customers see all 4 storefronts + live inventories
  // - Shop Owners NEVER subscribe to other shops; they ONLY subscribe to their single owned shop
  useEffect(() => {
    const emptyAllInv = {
      'malgudi-angadi': {},
      'akki-bele-house': {},
      'sakkare-spice': {},
      'chitha-express': {},
    };

    if (
      authInitializing ||
      !user?.uid ||
      suspendingAuthListeners ||
      !authSession
    ) {
      liveStatusOverridesRef.current = {};
      setShopOwnerships({});
      setAllShopsInventory(emptyAllInv);
      setOwnedShopDoc(null);
      setOwnedShopInventory({});
      return;
    }

    if (authSession.role === 'customer') {
      liveStatusOverridesRef.current = {};
      setOwnedShopDoc(null);
      setOwnedShopInventory({});

      const unsubOwnerships = subscribeShopOwnerships((next) => {
        setShopOwnerships(() => {
          const merged: Partial<Record<StoreId, ShopOwnershipDoc>> = { ...next };
          for (const store of STORES) {
            const sid = store.id;
            const override = liveStatusOverridesRef.current[sid];
            if (!override) continue;
            const fsDoc = next[sid];
            const fieldsMatch =
              fsDoc &&
              fsDoc.openingTime === override.openingTime &&
              fsDoc.closingTime === override.closingTime &&
              fsDoc.manualStatus === override.manualStatus;
            if (!fieldsMatch && override.updatedAtMs - (fsDoc?.updatedAtMs ?? 0) > 1500) {
              merged[sid] = {
                shopId: sid,
                nameEn: fsDoc?.nameEn ?? store.nameEn,
                ownerUid: fsDoc?.ownerUid ?? '',
                deliveryRadiusKm: fsDoc?.deliveryRadiusKm,
                merchantUpiId: fsDoc?.merchantUpiId,
                merchantUpiName: fsDoc?.merchantUpiName,
                openingTime: override.openingTime,
                closingTime: override.closingTime,
                manualStatus: override.manualStatus,
                updatedAtMs: override.updatedAtMs,
                hasPendingWrites: fsDoc?.hasPendingWrites,
              };
            } else {
              delete liveStatusOverridesRef.current[sid];
            }
          }
          return merged;
        });
      });

      const unsubLiveStream = subscribeLiveShopStatusStream((ev) => {
        setShopOwnerships((prev) => {
          const existing = prev[ev.shopId];
          if (ev.isSnapshot) {
            if (existing && ev.updatedAtMs <= (existing.updatedAtMs ?? 0) + 2000) {
              return prev;
            }
          } else {
            liveStatusOverridesRef.current[ev.shopId] = ev;
          }
          const storeMeta = STORE_MAP[ev.shopId];
          return {
            ...prev,
            [ev.shopId]: {
              shopId: ev.shopId,
              nameEn: existing?.nameEn ?? storeMeta.nameEn,
              ownerUid: existing?.ownerUid ?? '',
              deliveryRadiusKm: existing?.deliveryRadiusKm,
              merchantUpiId: existing?.merchantUpiId,
              merchantUpiName: existing?.merchantUpiName,
              openingTime: ev.openingTime,
              closingTime: ev.closingTime,
              manualStatus: ev.manualStatus,
              updatedAtMs: ev.updatedAtMs,
              hasPendingWrites: existing?.hasPendingWrites,
            },
          };
        });
      });

      const unsubInventory = subscribeAllShopsInventory(setAllShopsInventory);
      return () => {
        liveStatusOverridesRef.current = {};
        unsubOwnerships();
        unsubLiveStream();
        unsubInventory();
      };
    }

    // Shop Owner: wipe multi-shop customer caches and listen ONLY to the owner's single shop
    liveStatusOverridesRef.current = {};
    setShopOwnerships({});
    setAllShopsInventory(emptyAllInv);

    if (!ownedShopId || urlAccessForbidden) {
      setOwnedShopDoc(null);
      setOwnedShopInventory({});
      return;
    }

    const unsubSingleShop = subscribeSingleShopOwnership(
      ownedShopId,
      setOwnedShopDoc,
      () => {
        setOwnedShopDoc(null);
      }
    );
    const unsubSingleInv = subscribeSingleShopInventory(
      ownedShopId,
      setOwnedShopInventory,
      () => {
        setOwnedShopInventory({});
      }
    );

    return () => {
      unsubSingleShop();
      unsubSingleInv();
    };
  }, [
    authInitializing,
    user?.uid,
    suspendingAuthListeners,
    authSession?.role,
    authSession?.account.uid,
    ownedShopId,
    urlAccessForbidden,
  ]);

  // Attach owner-only private Firestore listeners ONLY when authenticated as Shop Owner AND server-confirmed
  const confirmedOwnedShopId = useMemo<StoreId | null>(() => {
    if (
      !ownedShopId ||
      suspendingAuthListeners ||
      authSession?.role !== 'owner' ||
      urlAccessForbidden
    ) {
      return null;
    }
    if (!ownedShopDoc || ownedShopDoc.hasPendingWrites) return null;
    if (ownedShopDoc.ownerUid !== user?.uid) return null;
    return ownedShopId;
  }, [
    ownedShopId,
    ownedShopDoc,
    suspendingAuthListeners,
    authSession?.role,
    urlAccessForbidden,
    user?.uid,
  ]);

  useEffect(() => {
    if (!confirmedOwnedShopId) {
      setOwnedShopCosts({});
      setOwnedShopOrders([]);
      return;
    }
    const unsubCosts = subscribeShopCosts(
      confirmedOwnedShopId,
      setOwnedShopCosts
    );
    const unsubOrders = subscribeShopOrders(
      confirmedOwnedShopId,
      setOwnedShopOrders
    );
    return () => {
      unsubCosts();
      unsubOrders();
    };
  }, [confirmedOwnedShopId]);

  // Subscribe to the signed-in customer's own tracked orders & saved addresses (ONLY when logged in as customer)
  useEffect(() => {
    if (!user || suspendingAuthListeners || authSession?.role !== 'customer') {
      setCustomerOrders([]);
      setSavedAddresses([]);
      return;
    }
    const unsubOrders = subscribeCustomerOrders(user.uid, setCustomerOrders);
    const unsubAddresses = subscribeCustomerAddresses(
      user.uid,
      setSavedAddresses
    );
    return () => {
      unsubOrders();
      unsubAddresses();
    };
  }, [user, suspendingAuthListeners, authSession?.role]);

  // Active saved address (default preferred address or first saved address)
  const activeSavedAddress = useMemo<SavedAddress | null>(() => {
    if (savedAddresses.length === 0) return null;
    const preferredId = authSession?.customer?.activeAddressId;
    if (preferredId) {
      const match = savedAddresses.find((a) => a.id === preferredId);
      if (match) return match;
    }
    return savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null;
  }, [savedAddresses, authSession?.customer?.activeAddressId]);

  // Auto-restore customer's confirmed coordinates from saved default address or customer profile
  useEffect(() => {
    if (authSession?.role !== 'customer') return;
    if (activeSavedAddress) {
      setUserLocation({
        lat: activeSavedAddress.lat,
        lng: activeSavedAddress.lng,
      });
    } else if (
      typeof authSession.customer?.lat === 'number' &&
      typeof authSession.customer?.lng === 'number'
    ) {
      setUserLocation({
        lat: authSession.customer.lat,
        lng: authSession.customer.lng,
      });
    }
  }, [
    authSession?.role,
    authSession?.customer?.lat,
    authSession?.customer?.lng,
    activeSavedAddress?.id,
    activeSavedAddress?.lat,
    activeSavedAddress?.lng,
  ]);

  // Persist lightweight UI & cart preferences locally (never persists credentials!)
  useEffect(() => {
    try {
      const payload: PersistedState = {
        lang,
        activeStoreId,
        cartStoreId,
        fulfilmentMode,
        cart,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [lang, activeStoreId, cartStoreId, fulfilmentMode, cart]);

  // Auto-dismiss transient toast
  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 3400);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  const activeStore = STORE_MAP[activeStoreId];
  const showToast = useCallback((msg: string) => setToastMsg(msg), []);

  const handleCustomerLogout = useCallback(async () => {
    setIsProfileOpen(false);
    setIsBasketOpen(false);
    setIsCustomerOrdersOpen(false);
    setIsChithaOpen(false);
    setIsLocationPickerOpen(false);
    setUserLocation(null);
    setSavedAddresses([]);
    setLocationError(null);
    setLocationPromptDismissed(false);
    setSuspendingAuthListeners(true);
    await new Promise((r) => setTimeout(r, 60));
    try {
      await signOutUser();
      authSessionUidRef.current = null;
      setAuthSession(null);
      showToast(
        lang === 'kn' ? 'ಲಾಗ್ ಔಟ್ ಆಗಿದೆ' : 'Signed out of customer account'
      );
    } finally {
      setSuspendingAuthListeners(false);
    }
  }, [lang, showToast]);

  const handleOwnerLogout = useCallback(async () => {
    setSuspendingAuthListeners(true);
    await new Promise((r) => setTimeout(r, 60));
    try {
      await signOutUser();
      authSessionUidRef.current = null;
      setAuthSession(null);
      setResolvedLegacyShopId(null);
      setOwnedShopDoc(null);
      setOwnedShopInventory({});
      setServerAccessDenied(null);
      clearUrlShopOverride();
      setUrlTamperState(inspectUrlForShopOverride());
      showToast(
        lang === 'kn'
          ? 'ಅಂಗಡಿ ಮಾಲೀಕ ಖಾತೆಯಿಂದ ಲಾಗ್ ಔಟ್ ಆಗಿದೆ'
          : 'Signed out of Shop Owner account'
      );
    } finally {
      setSuspendingAuthListeners(false);
    }
  }, [lang, showToast]);

  const handleReturnToOwnShop = useCallback(() => {
    clearUrlShopOverride();
    setUrlTamperState(inspectUrlForShopOverride());
    setServerAccessDenied(null);
  }, []);

  // Active customer-facing shop catalog (excludes hidden Needs Classification / Needs Review items)
  const activeShopCatalog = useMemo<Product[]>(
    () =>
      buildShopCatalog(
        activeStoreId,
        allShopsInventory[activeStoreId] ?? {}
      ).filter(isCustomerVisibleProduct),
    [activeStoreId, allShopsInventory]
  );

  const activeCatalogMap = useMemo<Record<string, Product>>(
    () => Object.fromEntries(activeShopCatalog.map((p) => [p.id, p])),
    [activeShopCatalog]
  );

  const cartCatalogMap = useMemo<Record<string, Product>>(() => {
    const list = buildShopCatalog(
      cartStoreId,
      allShopsInventory[cartStoreId] ?? {}
    );
    return Object.fromEntries(list.map((p) => [p.id, p]));
  }, [cartStoreId, allShopsInventory]);

  // Helper to resolve a product's unit config at a specific store
  const getUnitConfigForStore = useCallback(
    (product: Product, storeId: StoreId): ProductUnitConfig => {
      const inv = allShopsInventory[storeId]?.[product.id];
      return resolveUnitConfig(product, inv);
    },
    [allShopsInventory]
  );

  const getActiveUnitConfig = useCallback(
    (product: Product): ProductUnitConfig =>
      getUnitConfigForStore(product, activeStoreId),
    [getUnitConfigForStore, activeStoreId]
  );

  const getMinAlertQty = useCallback(
    (product: Product, storeId: StoreId): number => {
      const inv = allShopsInventory[storeId]?.[product.id];
      return resolveMinAlertBaseQty(product, inv);
    },
    [allShopsInventory]
  );

  // Live stock quantity resolver strictly in canonical base units (g / ml / pcs)
  const getStockQty = useCallback(
    (productId: string, storeId: StoreId): number => {
      const inv = allShopsInventory[storeId]?.[productId];
      const prod =
        activeCatalogMap[productId] ||
        cartCatalogMap[productId] ||
        PRODUCTS.find((p) => p.id === productId);
      if (!prod) {
        if (!inv || inv.deleted) return 0;
        return Math.max(0, Math.round(inv.stockBaseQty ?? inv.stockQty));
      }
      return resolveStockBaseQty(prod, storeId, inv);
    },
    [allShopsInventory, activeCatalogMap, cartCatalogMap]
  );

  // Live boolean StockMatrix across all 4 shops (canonical base-unit aware)
  const liveStockMatrix = useMemo<StockMatrix>(() => {
    const base = buildInitialStockMatrix();
    const matrix: StockMatrix = {};

    for (const p of PRODUCTS) {
      matrix[p.id] = { ...base[p.id] };
    }

    for (const store of STORES) {
      const invMap = allShopsInventory[store.id] ?? {};
      for (const rec of Object.values(invMap)) {
        if (isLegacyUnpricedStub(rec)) {
          continue;
        }
        if (!matrix[rec.productId]) {
          matrix[rec.productId] = {
            'malgudi-angadi': false,
            'akki-bele-house': false,
            'sakkare-spice': false,
            'chitha-express': false,
          };
        }
        const effectiveStock =
          typeof rec.stockBaseQty === 'number'
            ? rec.stockBaseQty
            : rec.stockQty;
        matrix[rec.productId][store.id] = !rec.deleted && effectiveStock > 0;
      }
    }
    return matrix;
  }, [allShopsInventory]);

  const activeCustomerOrdersCount = useMemo(
    () =>
      customerOrders.filter(
        (o) =>
          o.status !== 'Completed' &&
          o.status !== 'Delivered' &&
          o.status !== 'Cancelled' &&
          o.status !== 'Payment Rejected' &&
          o.status !== 'Payment Failed'
      ).length,
    [customerOrders]
  );

  // Compute real Haversine distances from customer's confirmed/detected coordinates
  // (falls back to Shivamogga reference center internally for tie-breaking only; UI never displays fake km before confirmation)
  const storeDistances = useMemo(() => {
    const refLat = userLocation?.lat ?? DEFAULT_MAP_CENTER[0];
    const refLng = userLocation?.lng ?? DEFAULT_MAP_CENTER[1];
    const map = {} as Record<StoreId, number>;
    for (const s of STORES) {
      map[s.id] = computeDistanceKm(refLat, refLng, s.lat, s.lng);
    }
    return map;
  }, [userLocation]);

  // Live per-shop maximum delivery radius (from Firestore /shops/{shopId} with store default fallback)
  const storeDeliveryRadii = useMemo(() => {
    const map = {} as Record<StoreId, number>;
    for (const s of STORES) {
      map[s.id] =
        shopOwnerships[s.id]?.deliveryRadiusKm ?? s.defaultDeliveryRadiusKm;
    }
    return map;
  }, [shopOwnerships]);

  // Live per-shop delivery availability evaluated via centralized Haversine + per-shop radius check
  const storeServiceability = useMemo(() => {
    const map = {} as Record<StoreId, ShopServiceability>;
    for (const s of STORES) {
      const check = checkShopDeliveryAvailability(
        s,
        userLocation,
        storeDeliveryRadii[s.id]
      );
      map[s.id] = {
        storeId: s.id,
        distanceKm: check.distanceKm ?? storeDistances[s.id],
        maxDeliveryRadiusKm: check.maxDeliveryRadiusKm,
        hasConfirmedLocation: check.hasConfirmedLocation,
        isDeliveryAvailable: check.isDeliveryAvailable,
      };
    }
    return map;
  }, [userLocation, storeDistances, storeDeliveryRadii]);

  const handleOpenLocationPicker = useCallback((initialCoords?: UserLocation) => {
    setLocationPickerInitialCoords(initialCoords ?? null);
    setIsLocationPickerOpen(true);
  }, []);

  // Auto-fallback to Self Pickup whenever customer's location is unconfirmed or outside the shop's delivery radius
  useEffect(() => {
    if (fulfilmentMode !== 'shop-delivery') return;
    const relevantStoreId = cart.length > 0 ? cartStoreId : activeStoreId;
    if (
      !userLocation ||
      storeServiceability[relevantStoreId]?.isDeliveryAvailable === false
    ) {
      setFulfilmentMode('self-pickup');
    }
  }, [
    fulfilmentMode,
    userLocation,
    cart.length,
    cartStoreId,
    activeStoreId,
    storeServiceability,
  ]);

  const handleSelectFulfilment = useCallback(
    (mode: FulfilmentMode, targetStoreId?: StoreId) => {
      if (mode === 'shop-delivery') {
        const checkStoreId =
          targetStoreId ?? (cart.length > 0 ? cartStoreId : activeStoreId);
        const svc = storeServiceability[checkStoreId];
        if (!userLocation || !svc?.hasConfirmedLocation) {
          showToast(
            lang === 'kn'
              ? 'ಅಂಗಡಿ ವಿತರಣೆ ಪರಿಶೀಲಿಸಲು ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ'
              : 'Please select your location first to check delivery availability'
          );
          setFulfilmentMode('self-pickup');
          handleOpenLocationPicker();
          return;
        }
        if (svc.isDeliveryAvailable === false) {
          const shop = STORE_MAP[checkStoreId];
          showToast(
            lang === 'kn'
              ? `ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ: ${shop.nameKn} (${svc.maxDeliveryRadiusKm} km) — ಸ್ವಯಂ ಪಿಕಪ್ ಲಭ್ಯವಿದೆ`
              : `Outside Delivery Area: ${shop.nameEn} delivers within ${svc.maxDeliveryRadiusKm} km — Self Pickup available`
          );
          setFulfilmentMode('self-pickup');
          return;
        }
      }
      setFulfilmentMode(mode);
    },
    [
      userLocation,
      cart.length,
      cartStoreId,
      activeStoreId,
      storeServiceability,
      lang,
      showToast,
      handleOpenLocationPicker,
    ]
  );

  const handleRequestLocation = useCallback(
    async (openPickerOnSuccess = false) => {
      setLocationError(null);
      setLocationLoading(true);
      const res = await detectCurrentGpsPosition(lang);
      setLocationLoading(false);

      if (!res.ok) {
        setLocationError(res.message);
        return;
      }

      setUserLocation(res.location);
      if (openPickerOnSuccess) {
        setLocationPickerInitialCoords(res.location);
        setIsLocationPickerOpen(true);
      } else {
        showToast(
          lang === 'kn'
            ? 'ನಿಮ್ಮ ಸ್ಥಳದ ಆಧಾರದ ಮೇಲೆ ಹತ್ತಿರದ ಅಂಗಡಿಗಳ ದೂರ ನವೀಕರಿಸಲಾಗಿದೆ'
            : 'Updated nearby shop distances from your live GPS location'
        );
      }
    },
    [lang, showToast]
  );

  // Direct Shop Catalogue Navigation
  const handleOpenShopCatalogue = (id: StoreId) => {
    setActiveStoreId(id);
    if (cart.length === 0) {
      setCartStoreId(id);
    }
    setDesiredUnavailableIds([]);
    setView('catalogue');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToShops = () => {
    setView('shops');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Distinct item lines in basket
  const totalBasketCount = useMemo(
    () => cart.filter((item) => item.quantity > 0).length,
    [cart]
  );

  // Changes whenever any item is added, removed, or has its quantity updated
  const basketUpdateSignature = useMemo(
    () => cart.map((item) => `${item.productId}:${item.quantity}`).join('|'),
    [cart]
  );

  const activeStoreSubtotal = useMemo(() => {
    if (cartStoreId !== activeStoreId) return 0;
    const sum = cart.reduce((acc, c) => {
      const prod = activeCatalogMap[c.productId];
      if (!prod) return acc;
      const cfg = getUnitConfigForStore(prod, activeStoreId);
      return acc + computeLinePrice(c.quantity, prod.price, cfg);
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [cart, cartStoreId, activeStoreId, activeCatalogMap, getUnitConfigForStore]);

  const handleSelectCategory = useCallback((cat: 'All' | ProductCategory) => {
    setSelectedCategory(cat);
    setSelectedSubcategory('All');
    setSelectedBrand('All');
  }, []);

  // Exact Product Identity Search (EN / KN / HI / Brand / Category / Size) + Category/Subcategory/Brand + Price Sort
  const filteredProducts = useMemo(() => {
    const searched = searchProductsByIdentity(activeShopCatalog, searchQuery);
    const byCategory =
      selectedCategory === 'All'
        ? searched
        : searched.filter((p) => p.category === selectedCategory);
    const bySubcategory =
      selectedSubcategory === 'All'
        ? byCategory
        : byCategory.filter((p) => (p.subcategory || '') === selectedSubcategory);
    const byBrand =
      selectedBrand === 'All'
        ? bySubcategory
        : bySubcategory.filter((p) => (p.brandName || '').trim() === selectedBrand);

    if (priceSort === 'default') return byBrand;

    return [...byBrand].sort((a, b) => {
      const aUnpriced = Boolean(a.priceUnavailable) || a.price <= 0;
      const bUnpriced = Boolean(b.priceUnavailable) || b.price <= 0;
      if (aUnpriced && bUnpriced) return 0;
      if (aUnpriced) return 1;
      if (bUnpriced) return -1;
      return priceSort === 'price-asc' ? a.price - b.price : b.price - a.price;
    });
  }, [
    activeShopCatalog,
    searchQuery,
    selectedCategory,
    selectedSubcategory,
    selectedBrand,
    priceSort,
  ]);

  // Single-shop cart addition using canonical minOrderBaseQty & stepBaseQty with strict stock & price guard
  const handleAddToCart = (productId: string) => {
    const prod = activeCatalogMap[productId];
    if (!prod) return;
    if (prod.priceUnavailable || prod.price <= 0) {
      showToast(
        lang === 'kn'
          ? 'ಈ ವಸ್ತು ಸದ್ಯಕ್ಕೆ ಸ್ಟಾಕ್‌ನಲ್ಲಿಲ್ಲ'
          : 'This item is currently OUT OF STOCK'
      );
      return;
    }
    const unitCfg = getUnitConfigForStore(prod, activeStoreId);
    const availQty = getStockQty(productId, activeStoreId);

    if (availQty < unitCfg.minOrderBaseQty) {
      showToast(
        lang === 'kn'
          ? 'ಈ ವಸ್ತು ಸದ್ಯಕ್ಕೆ ಸ್ಟಾಕ್‌ನಲ್ಲಿಲ್ಲ'
          : 'This item is currently out of stock'
      );
      return;
    }

    setLastOrder(null);
    if (cart.length > 0 && cartStoreId !== activeStoreId) {
      setCartStoreId(activeStoreId);
      setCart([{ productId, quantity: unitCfg.minOrderBaseQty }]);
      showToast(
        lang === 'kn'
          ? `ಬುಟ್ಟಿಯನ್ನು ${activeStore.nameKn} ಗೆ ಬದಲಿಸಲಾಗಿದೆ (ಒಂದೇ ಅಂಗಡಿ ಆರ್ಡರ್)`
          : `Started fresh basket at ${activeStore.nameEn} (orders stay with one shop)`
      );
      return;
    }

    setCartStoreId(activeStoreId);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.productId === productId);
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + unitCfg.stepBaseQty;
        if (nextQty > availQty) {
          showToast(
            lang === 'kn'
              ? `ಗರಿಷ್ಠ ಲಭ್ಯವಿರುವ ಸ್ಟಾಕ್ (${formatBaseQty(availQty, unitCfg, lang)}) ತಲುಪಿದೆ`
              : `Maximum available stock (${formatBaseQty(availQty, unitCfg, lang)}) reached`
          );
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: nextQty };
        return next;
      }
      return [...prev, { productId, quantity: unitCfg.minOrderBaseQty }];
    });
  };

  const handleUpdateCartQty = (productId: string, deltaBaseQty: number) => {
    const targetStore = cartStoreId;
    const prod = cartCatalogMap[productId] || activeCatalogMap[productId];
    if (!prod) return;
    const unitCfg = getUnitConfigForStore(prod, targetStore);
    const availQty = getStockQty(productId, targetStore);

    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.quantity + deltaBaseQty;
          if (deltaBaseQty < 0 && nextQty < unitCfg.minOrderBaseQty) {
            return { ...item, quantity: 0 };
          }
          if (deltaBaseQty > 0 && nextQty > availQty) {
            showToast(
              lang === 'kn'
                ? `ಕೇವಲ ${formatBaseQty(availQty, unitCfg, lang)} ಸ್ಟಾಕ್‌ನಲ್ಲಿ ಲಭ್ಯವಿದೆ`
                : `Only ${formatBaseQty(availQty, unitCfg, lang)} available in stock`
            );
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0)
    );
  };

  // Used by ChithaModal (strict single-shop addition in canonical base units with stock cap)
  const handleAddItemsFromChitha = (
    targetStoreId: StoreId,
    items: { productId: string; quantity: number }[],
    switchStoreAndReplace = false
  ) => {
    if (items.length === 0) return;
    setLastOrder(null);
    setActiveStoreId(targetStoreId);
    setView('catalogue');

    const shouldReplace =
      switchStoreAndReplace || (cart.length > 0 && cartStoreId !== targetStoreId);

    const targetCatalog = buildShopCatalog(
      targetStoreId,
      allShopsInventory[targetStoreId] ?? {}
    );
    const targetMap = Object.fromEntries(targetCatalog.map((p) => [p.id, p]));

    setCartStoreId(targetStoreId);
    setCart((prev) => {
      const base = shouldReplace ? [] : [...prev];
      for (const add of items) {
        const prod = targetMap[add.productId];
        if (!prod || prod.priceUnavailable || prod.price <= 0) continue;
        const unitCfg = getUnitConfigForStore(prod, targetStoreId);
        const availQty = getStockQty(add.productId, targetStoreId);
        if (availQty < unitCfg.minOrderBaseQty) continue;

        const idx = base.findIndex((c) => c.productId === add.productId);
        if (idx >= 0) {
          const snapped = snapToValidStep(
            base[idx].quantity + add.quantity,
            unitCfg,
            availQty
          );
          if (snapped > 0) {
            base[idx] = { ...base[idx], quantity: snapped };
          }
        } else {
          const snapped = snapToValidStep(add.quantity, unitCfg, availQty);
          if (snapped > 0) {
            base.push({ productId: add.productId, quantity: snapped });
          }
        }
      }
      return base;
    });

    setDesiredUnavailableIds([]);
    const store = STORE_MAP[targetStoreId];
    showToast(
      lang === 'kn'
        ? `${store.nameKn} ಬುಟ್ಟಿಗೆ ${items.length} ವಸ್ತುಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ`
        : `Added ${items.length} item${items.length > 1 ? 's' : ''} to ${store.nameEn} cart`
    );
  };

  // Switch entire basket to a nearby shop that can fulfil 100% of items & quantities
  const handleSwitchEntireBasketToShop = (
    targetStoreId: StoreId,
    includeProductIds: string[] = []
  ) => {
    setLastOrder(null);
    setCartStoreId(targetStoreId);
    setActiveStoreId(targetStoreId);
    setView('catalogue');

    const targetCatalog = buildShopCatalog(
      targetStoreId,
      allShopsInventory[targetStoreId] ?? {}
    );
    const targetMap = Object.fromEntries(targetCatalog.map((p) => [p.id, p]));

    setCart((prev) => {
      const next = prev
        .map((c) => {
          const prod = targetMap[c.productId];
          if (!prod || prod.priceUnavailable || prod.price <= 0) {
            return { ...c, quantity: 0 };
          }
          const unitCfg = getUnitConfigForStore(prod, targetStoreId);
          const cap = getStockQty(c.productId, targetStoreId);
          return {
            ...c,
            quantity: snapToValidStep(c.quantity, unitCfg, cap),
          };
        })
        .filter((c) => c.quantity > 0);

      for (const pid of includeProductIds) {
        const prod = targetMap[pid];
        if (!prod || prod.priceUnavailable || prod.price <= 0) continue;
        const unitCfg = getUnitConfigForStore(prod, targetStoreId);
        const cap = getStockQty(pid, targetStoreId);
        if (
          !next.some((c) => c.productId === pid) &&
          cap >= unitCfg.minOrderBaseQty
        ) {
          next.push({ productId: pid, quantity: unitCfg.minOrderBaseQty });
        }
      }
      return next;
    });

    setDesiredUnavailableIds([]);
    const dest = STORE_MAP[targetStoreId];
    showToast(
      lang === 'kn'
        ? `ಸಂಪೂರ್ಣ ಬುಟ್ಟಿಯನ್ನು ${dest.nameKn} ಗೆ ಬದಲಿಸಲಾಗಿದೆ`
        : `Switched your entire basket to ${dest.nameEn}`
    );
  };

  const handleToggleDesiredUnavailable = (productId: string) => {
    setDesiredUnavailableIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const handlePlaceOrder = (order: PlacedOrder) => {
    setLastOrder(order);
    setCart([]);
    setDesiredUnavailableIds([]);
    if (order.paymentMethod === 'UPI' && order.paymentStatus === 'Awaiting Verification') {
      showToast(
        lang === 'kn'
          ? `ಆರ್ಡರ್ ${order.orderNumber} UPI ಪಾವತಿ ಸಲ್ಲಿಸಲಾಗಿದೆ — ಪರಿಶೀಲನೆ ಬಾಕಿಯಿದೆ`
          : `Payment submitted for Order ${order.orderNumber} (Awaiting Verification)`
      );
    } else {
      showToast(
        lang === 'kn'
          ? `ಆರ್ಡರ್ ${order.orderNumber} ದೃಢಪಟ್ಟಿದೆ (ನಗದು - COD)!`
          : `Order ${order.orderNumber} confirmed (Cash on Delivery)!`
      );
    }
  };

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (q.trim() && view === 'shops') {
      setView('catalogue');
    }
  };

  const handleVoiceListDetected = (transcript: string) => {
    setPendingVoiceTranscript(transcript);
    setIsChithaOpen(true);
  };

  // ── 0. INITIAL AUTH SESSION CHECK ──
  if (authInitializing) {
    return (
      <div className="min-h-screen bg-[#FCFBF7] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#EAF5EE] border border-[#236B48]/20 flex items-center justify-center mb-3">
          <Store className="w-6 h-6 text-[#236B48]" />
        </div>
        <div className="flex items-center gap-2 text-sm font-medium text-[#5F645E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#236B48]" />
          <span>Loading KiranaSetu...</span>
        </div>
      </div>
    );
  }

  // ── 1. EMAIL & PASSWORD LOGIN / REGISTRATION / FORGOT PASSWORD SCREEN ──
  if (!authSession) {
    return (
      <LoginPage
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'en' ? 'kn' : 'en'))}
        onAuthenticated={({
          user: signedUser,
          account,
          customerProfile: custProf,
        }) => {
          authSessionUidRef.current = signedUser.uid;
          setUser(signedUser);
          setAuthSession({
            role: account.role,
            account,
            customer: custProf,
          });
          setView('shops');
          showToast(
            lang === 'kn'
              ? `ಸ್ವಾಗತ, ${account.name}!`
              : `Welcome, ${account.name}!`
          );
        }}
      />
    );
  }

  // ── 2. DEDICATED SHOP OWNER DASHBOARD (Strictly Isolated from Customer Storefront & Other Shops) ──
  if (authSession.role === 'owner') {
    return (
      <div className="min-h-screen bg-[#FCFBF7] text-[#1F241F]">
        <ShopOwnerPortal
          isOpen={true}
          fullPageMode={true}
          onClose={() => {}}
          lang={lang}
          user={user}
          ownerAccount={authSession.account}
          onSignOut={handleOwnerLogout}
          ownedShopDoc={ownedShopDoc}
          ownedShopId={ownedShopId}
          onShopClaimed={(sid) => {
            setServerAccessDenied(null);
            setResolvedLegacyShopId(sid);
            setAuthSession((prev) =>
              prev && prev.role === 'owner'
                ? {
                    ...prev,
                    account: { ...prev.account, shopId: sid },
                  }
                : prev
            );
          }}
          urlAccessForbidden={urlAccessForbidden}
          onReturnToOwnShop={handleReturnToOwnShop}
          shopInventory={ownedShopInventory}
          shopCosts={ownedShopCosts}
          shopOrders={ownedShopOrders}
          onNotify={showToast}
        />

        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-20 right-4 z-50 flex items-center gap-2 rounded-full border border-[#CEE6D7] bg-white px-4 py-2.5 text-xs font-semibold text-[#1F241F] shadow-[0_10px_28px_-10px_rgba(31,36,31,0.2)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#236B48]" />
            <span>{toastMsg}</span>
          </div>
        )}
      </div>
    );
  }

  // ── 3. CUSTOMER EXPERIENCE (Exact Preserved KiranaSetu Homepage & Storefronts; Zero Owner Access) ──
  const customerProfile: CustomerProfile = authSession.customer ?? {
    customerId: authSession.account.uid,
    email: authSession.account.email,
    name: authSession.account.name,
    mobile: authSession.account.phone ?? '',
    address: authSession.account.address ?? '',
  };

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      region="IN"
      language="en"
    >
      <div id="top" className="min-h-screen bg-[#FCFBF7] text-[#1F241F]">
        {gmpQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Sticky Frosted Top Navbar (Exact Preserved Theme; Customer Role Only) */}
      <Navbar
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'en' ? 'kn' : 'en'))}
        activeStore={activeStore}
        view={view}
        onGoToShops={handleGoToShops}
        onOpenShopPortal={() => handleOpenShopCatalogue(activeStoreId)}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        onVoiceListDetected={handleVoiceListDetected}
        onOpenChitha={() => setIsChithaOpen(true)}
        onOpenCustomerOrders={() => setIsCustomerOrdersOpen(true)}
        activeOrdersCount={activeCustomerOrdersCount}
        totalBasketCount={totalBasketCount}
        basketUpdateSignature={basketUpdateSignature}
        onOpenBasket={() => setIsBasketOpen(true)}
        customerProfile={customerProfile}
        activeSavedAddress={activeSavedAddress}
        hasConfirmedLocation={Boolean(userLocation)}
        onOpenLocationPicker={() => handleOpenLocationPicker()}
        onOpenProfile={() => setIsProfileOpen(true)}
        onLogout={() => void handleCustomerLogout()}
      />

      {/* Direct Shop Navigation Views */}
      <main>
        {view === 'shops' ? (
          <>
            {/* Blinkit/Zepto-Style Non-Blocking Location Detection & Address Strip */}
            {!activeSavedAddress && !locationPromptDismissed && (
              <section
                aria-label="Delivery Location Detection"
                className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8"
              >
                <div className="rounded-2xl border border-[#CEE6D7] bg-[#F4FAF6] px-4 py-3.5 shadow-[0_2px_10px_-6px_rgba(35,107,72,0.16)]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#236B48] text-white">
                        <MapPin className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-display text-base font-semibold text-[#1F241F]">
                          {lang === 'kn'
                            ? 'ನಿಮ್ಮ ವಿತರಣಾ ಸ್ಥಳವನ್ನು ದೃಢೀಕರಿಸಿ'
                            : 'Where should your neighborhood Kirana deliver?'}
                        </h2>
                        <p className="mt-0.5 text-xs text-[#4D5E54]">
                          {lang === 'kn'
                            ? 'ನಿಖರ ಅಂಗಡಿ ದೂರ ಮತ್ತು ತ್ವರಿತ ಚೆಕ್‌ಔಟ್‌ಗಾಗಿ ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಸ್ಥಳವನ್ನು ಗುರುತಿಸಿ ಅಥವಾ ವಿಳಾಸವನ್ನು ಉಳಿಸಿ.'
                            : 'Detect your live GPS location or pin your doorstep on Google Maps to see exact distances to registered Kirana stores.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRequestLocation(true)}
                        disabled={locationLoading}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#1B5539] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        {locationLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Crosshair className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {locationLoading
                            ? lang === 'kn'
                              ? 'ಸ್ಥಳ ಹುಡುಕಲಾಗುತ್ತಿದೆ...'
                              : 'Detecting Location...'
                            : lang === 'kn'
                              ? 'ನನ್ನ ಪ್ರಸ್ತುತ ಸ್ಥಳ ಬಳಸಿ'
                              : 'Use My Current Location'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenLocationPicker()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C7DFD0] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1F241F] transition-colors hover:bg-[#FCFBF7] whitespace-nowrap cursor-pointer"
                      >
                        <Navigation className="h-3.5 w-3.5 text-[#236B48]" />
                        <span>
                          {lang === 'kn'
                            ? 'ವಿಳಾಸ ಕೈಯಾರೆ ಆಯ್ಕೆಮಾಡಿ'
                            : 'Select Manually'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setLocationPromptDismissed(true)}
                        aria-label="Dismiss location banner"
                        className="rounded-lg p-1.5 text-[#5F645E] hover:bg-[#E4F0E9] hover:text-[#1F241F] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {locationError && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-xs text-[#8E3519]">
                      <span className="flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B84A27]" />
                        <span>{locationError}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenLocationPicker()}
                        className="font-semibold underline hover:text-[#66230E] cursor-pointer"
                      >
                        {lang === 'kn' ? 'ಕೈಯಾರೆ ನಮೂದಿಸಿ' : 'Enter Manually'}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 4-Column Pastel Postcard Storefront Cards (Exact Preserved Design) */}
            <StorefrontGrid
              lang={lang}
              activeStoreId={activeStoreId}
              cartStoreId={cartStoreId}
              totalBasketCount={totalBasketCount}
              storeDistances={storeDistances}
              storeDeliveryRadii={storeDeliveryRadii}
              storeServiceability={storeServiceability}
              shopOwnerships={shopOwnerships}
              hasConfirmedLocation={Boolean(userLocation)}
              onSelectStore={handleOpenShopCatalogue}
              onOpenLocationPicker={() => handleOpenLocationPicker()}
            />

            {/* Interactive Google Maps Nearby Kirana Locator */}
            <NearbyShopsMap
              lang={lang}
              activeStoreId={activeStoreId}
              userLocation={userLocation}
              activeSavedAddress={activeSavedAddress}
              locationLoading={locationLoading}
              locationError={locationError}
              onRequestLocation={() => void handleRequestLocation(false)}
              onOpenLocationPicker={handleOpenLocationPicker}
              storeDistances={storeDistances}
              storeDeliveryRadii={storeDeliveryRadii}
              shopOwnerships={shopOwnerships}
              onOpenShopCatalogue={handleOpenShopCatalogue}
            />
          </>
        ) : (
          <>
            {/* Selected Shop Courtyard Banner + Clear Back to Nearby Shops */}
            <CourtyardBanner
              lang={lang}
              activeStore={activeStore}
              ownershipDoc={shopOwnerships[activeStore.id]}
              distanceKm={storeDistances[activeStore.id]}
              hasConfirmedLocation={Boolean(userLocation)}
              onOpenLocationPicker={() => handleOpenLocationPicker()}
              activeStoreSubtotal={activeStoreSubtotal}
              onBackToShops={handleGoToShops}
            />

            {/* Selected Shop Product Catalogue Only */}
            <ProductGrid
              lang={lang}
              activeStore={activeStore}
              cartStoreId={cartStoreId}
              allShopProducts={activeShopCatalog}
              products={filteredProducts}
              catalogMap={activeCatalogMap}
              selectedCategory={selectedCategory}
              onSelectCategory={handleSelectCategory}
              selectedSubcategory={selectedSubcategory}
              onSelectSubcategory={setSelectedSubcategory}
              selectedBrand={selectedBrand}
              onSelectBrand={setSelectedBrand}
              priceSort={priceSort}
              onPriceSortChange={setPriceSort}
              stockMatrix={liveStockMatrix}
              getStockQty={getStockQty}
              getUnitConfig={getActiveUnitConfig}
              getMinAlertQty={getMinAlertQty}
              storeDistances={storeDistances}
              cart={cart}
              desiredUnavailableIds={desiredUnavailableIds}
              onToggleDesiredUnavailable={handleToggleDesiredUnavailable}
              onClearDesiredUnavailable={() => setDesiredUnavailableIds([])}
              onAddToCart={handleAddToCart}
              onUpdateCartQty={handleUpdateCartQty}
              onSwitchEntireBasketToShop={handleSwitchEntireBasketToShop}
              onResetFilters={() => {
                setSearchQuery('');
                setSelectedCategory('All');
                setSelectedSubcategory('All');
                setSelectedBrand('All');
                setPriceSort('default');
              }}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
            />
          </>
        )}
      </main>

      {/* Voice Typing + Upload Image / Camera OCR Chitha Modal */}
      <ChithaModal
        isOpen={isChithaOpen}
        onClose={() => setIsChithaOpen(false)}
        lang={lang}
        activeStore={activeStore}
        catalog={activeShopCatalog}
        stockMatrix={liveStockMatrix}
        getStockQty={getStockQty}
        getUnitConfig={getActiveUnitConfig}
        storeDistances={storeDistances}
        initialTranscript={pendingVoiceTranscript}
        onClearInitialTranscript={() => setPendingVoiceTranscript('')}
        onAddItemsToStore={handleAddItemsFromChitha}
      />

      {/* Single-Shop Floating Bottom Basket Bar & Slide-Over Drawer */}
      <BasketBarAndDrawer
        lang={lang}
        cartStoreId={cartStoreId}
        cart={cart}
        catalogMap={cartCatalogMap}
        stockMatrix={liveStockMatrix}
        getStockQty={getStockQty}
        getUnitConfigForStore={getUnitConfigForStore}
        storeDistances={storeDistances}
        hasConfirmedLocation={Boolean(userLocation)}
        cartStoreServiceability={storeServiceability[cartStoreId]}
        cartStoreOwnership={shopOwnerships[cartStoreId]}
        fulfilmentMode={fulfilmentMode}
        onSelectFulfilment={(mode) => handleSelectFulfilment(mode, cartStoreId)}
        onOpenLocationPicker={() => {
          setIsBasketOpen(false);
          handleOpenLocationPicker();
        }}
        isDrawerOpen={isBasketOpen}
        onOpenDrawer={() => setIsBasketOpen(true)}
        onCloseDrawer={() => setIsBasketOpen(false)}
        onUpdateCartQty={handleUpdateCartQty}
        onSwitchEntireBasketToShop={(targetId) =>
          handleSwitchEntireBasketToShop(targetId)
        }
        onClearCart={() => setCart([])}
        onPlaceOrder={handlePlaceOrder}
        lastOrder={lastOrder}
        onDismissLastOrder={() => setLastOrder(null)}
        user={user}
        customerProfile={customerProfile}
        onOpenCustomerOrders={() => setIsCustomerOrdersOpen(true)}
      />

      {/* Customer Profile Modal */}
      <CustomerProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        lang={lang}
        profile={customerProfile}
        firebaseUser={user}
        onProfileUpdated={(updated) => {
          setAuthSession((prev) =>
            prev
              ? {
                  ...prev,
                  account: {
                    ...prev.account,
                    name: updated.name,
                    phone: updated.mobile || undefined,
                    address: updated.address || undefined,
                  },
                  customer: updated,
                }
              : prev
          );
          showToast(
            lang === 'kn' ? 'ಪ್ರೊಫೈಲ್ ನವೀಕರಿಸಲಾಗಿದೆ' : 'Profile updated'
          );
        }}
        onOpenLocationPicker={() => handleOpenLocationPicker()}
        onLogout={() => void handleCustomerLogout()}
      />

      {/* Blinkit/Zepto-Style Location & Saved Address Selector Modal */}
      {user && (
        <LocationSelectorModal
          isOpen={isLocationPickerOpen}
          onClose={() => {
            setIsLocationPickerOpen(false);
            setLocationPickerInitialCoords(null);
          }}
          lang={lang}
          uid={user.uid}
          activeStoreId={activeStoreId}
          customerProfile={customerProfile}
          savedAddresses={savedAddresses}
          currentLocation={userLocation}
          initialCoords={locationPickerInitialCoords}
          storeDeliveryRadii={storeDeliveryRadii}
          onOpenShopCatalogue={handleOpenShopCatalogue}
          onLocationConfirmed={({ location, address, formattedAddress }) => {
            setUserLocation(location);
            setLocationError(null);
            setAuthSession((prev) =>
              prev
                ? {
                    ...prev,
                    account: {
                      ...prev.account,
                      address: formattedAddress,
                    },
                    customer: {
                      ...(prev.customer ?? customerProfile),
                      address: formattedAddress,
                      activeAddressId: address.id,
                      lat: location.lat,
                      lng: location.lng,
                      updatedAtMs: Date.now(),
                    },
                  }
                : prev
            );
            showToast(
              lang === 'kn'
                ? `${address.label} ವಿಳಾಸವನ್ನು ದೃಢೀಕರಿಸಲಾಗಿದೆ`
                : `Delivery location confirmed (${address.label})`
            );
          }}
        />
      )}

      {/* Customer Live 6-Stage Order Tracking Drawer */}
      <CustomerOrdersModal
        isOpen={isCustomerOrdersOpen}
        onClose={() => setIsCustomerOrdersOpen(false)}
        lang={lang}
        user={user}
        orders={customerOrders}
      />

        {/* Light Courtyard Toast Feedback */}
        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-20 right-4 z-50 flex items-center gap-2 rounded-full border border-[#CEE6D7] bg-white px-4 py-2.5 text-xs font-semibold text-[#1F241F] shadow-[0_10px_28px_-10px_rgba(31,36,31,0.2)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#236B48]" />
            <span>{toastMsg}</span>
          </div>
        )}
      </div>
    </APIProvider>
  );
}

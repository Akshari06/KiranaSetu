import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  Minus,
  PackageCheck,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { Product, StockMatrix } from '../data/products';
import { ProductImage } from './ProductImage';
import {
  FULFILMENT_OPTIONS,
  FulfilmentMode,
  STORE_MAP,
  StoreId,
} from '../data/stores';
import {
  findCompleteFulfilmentShops,
  StockQtyResolver,
} from '../utils/chithaMatcher';
import {
  computeLinePrice,
  formatBaseQty,
  formatPricePerUnit,
} from '../utils/unitMath';
import { evaluateLiveShopStatus } from '../utils/shopHours';
import { placeTrackedOrder, placeUpiQrOrderWithUtr } from '../services/kiranaDb';
import {
  buildUpiAppDeepLink,
  buildUpiPaymentUri,
  detectMobileDevice,
  formatExactInr,
  generateUniqueOrderNumber,
  generateUpiQrDataUrl,
  isValidMerchantUpiId,
  isValidUtrNumber,
  normalizeUtrNumber,
  uploadPaymentScreenshot,
} from '../services/upiPayments';
import {
  CartItem,
  CustomerProfile,
  KiranaOrderItem,
  Language,
  PaymentMethod,
  PlacedOrder,
  ProductUnitConfig,
  ShopOwnershipDoc,
  ShopServiceability,
  UpiChannel,
} from '../types';

const UPI_APP_OPTIONS: Array<{
  id: UpiChannel;
  labelEn: string;
  labelKn: string;
  badgeText: string;
  badgeBg: string;
  badgeFg: string;
}> = [
  {
    id: 'Google Pay',
    labelEn: 'Google Pay',
    labelKn: 'ಗೂಗಲ್ ಪೇ',
    badgeText: 'G',
    badgeBg: '#EBF3FE',
    badgeFg: '#1A56DB',
  },
  {
    id: 'PhonePe',
    labelEn: 'PhonePe',
    labelKn: 'ಫೋನ್‌ಪೇ',
    badgeText: 'Pe',
    badgeBg: '#F3EEFB',
    badgeFg: '#5F259F',
  },
  {
    id: 'Paytm',
    labelEn: 'Paytm',
    labelKn: 'ಪೇಟಿಎಂ',
    badgeText: 'Pt',
    badgeBg: '#E6F5FC',
    badgeFg: '#0070BA',
  },
  {
    id: 'BHIM UPI',
    labelEn: 'BHIM UPI',
    labelKn: 'ಭೀಮ್ UPI',
    badgeText: 'BH',
    badgeBg: '#FFF1E6',
    badgeFg: '#C85012',
  },
  {
    id: 'Other UPI Apps',
    labelEn: 'Other UPI Apps',
    labelKn: 'ಇತರೆ UPI ಆ್ಯಪ್',
    badgeText: 'QR',
    badgeBg: '#EAF5EE',
    badgeFg: '#236B48',
  },
];

interface BasketBarAndDrawerProps {
  lang: Language;
  cartStoreId: StoreId;
  cart: CartItem[];
  catalogMap: Record<string, Product>;
  stockMatrix: StockMatrix;
  getStockQty: StockQtyResolver;
  getUnitConfigForStore: (product: Product, storeId: StoreId) => ProductUnitConfig;
  storeDistances: Record<StoreId, number>;
  hasConfirmedLocation: boolean;
  cartStoreServiceability: ShopServiceability;
  cartStoreOwnership?: ShopOwnershipDoc;
  fulfilmentMode: FulfilmentMode;
  onSelectFulfilment: (mode: FulfilmentMode) => void;
  onOpenLocationPicker: () => void;
  isDrawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onUpdateCartQty: (productId: string, deltaBaseQty: number) => void;
  onSwitchEntireBasketToShop: (targetStoreId: StoreId) => void;
  onClearCart: () => void;
  onPlaceOrder: (order: PlacedOrder) => void;
  lastOrder: PlacedOrder | null;
  onDismissLastOrder: () => void;
  user: User | null;
  customerProfile: CustomerProfile;
  onOpenCustomerOrders: () => void;
}

export const BasketBarAndDrawer: React.FC<BasketBarAndDrawerProps> = ({
  lang,
  cartStoreId,
  cart,
  catalogMap,
  stockMatrix,
  getStockQty,
  getUnitConfigForStore,
  storeDistances,
  hasConfirmedLocation,
  cartStoreServiceability,
  cartStoreOwnership,
  fulfilmentMode,
  onSelectFulfilment,
  onOpenLocationPicker,
  isDrawerOpen,
  onOpenDrawer,
  onCloseDrawer,
  onUpdateCartQty,
  onSwitchEntireBasketToShop,
  onClearCart,
  onPlaceOrder,
  lastOrder,
  onDismissLastOrder,
  user,
  customerProfile,
  onOpenCustomerOrders,
}) => {
  const [customerName, setCustomerName] = useState(
    customerProfile.name || user?.displayName || ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    customerProfile.mobile || ''
  );
  const [customerAddress, setCustomerAddress] = useState(
    customerProfile.address || ''
  );

  // Payment method state: UPI QR Code or Cash on Delivery (COD)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [upiChannel, setUpiChannel] = useState<UpiChannel>('Google Pay');
  const [utrInput, setUtrInput] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(
    null
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<{
    isMobile: boolean;
    isIos: boolean;
  }>(() => detectMobileDevice());
  const [showQrOnMobile, setShowQrOnMobile] = useState(false);
  const [upiLaunchNotice, setUpiLaunchNotice] = useState<string | null>(null);
  const [copiedMerchantUpi, setCopiedMerchantUpi] = useState(false);
  const [copiedUtrReceipt, setCopiedUtrReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittingPhase, setSubmittingPhase] = useState<
    'idle' | 'uploading' | 'saving'
  >('idle');
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncDevice = () => setDeviceInfo(detectMobileDevice());
    syncDevice();
    window.addEventListener('resize', syncDevice);
    return () => window.removeEventListener('resize', syncDevice);
  }, []);

  useEffect(() => {
    setCustomerName(customerProfile.name || user?.displayName || '');
    setCustomerPhone(customerProfile.mobile || '');
    if (customerProfile.address) {
      setCustomerAddress(customerProfile.address);
    }
  }, [customerProfile, user]);

  // Clean up object URL when screenshot changes or unmounts
  useEffect(() => {
    return () => {
      if (screenshotPreviewUrl) {
        URL.revokeObjectURL(screenshotPreviewUrl);
      }
    };
  }, [screenshotPreviewUrl]);

  const [barBounceTick, setBarBounceTick] = useState(0);
  const prevCartSigRef = useRef<string | null>(null);
  const cartQuantitySig = useMemo(
    () => cart.map((item) => `${item.productId}:${item.quantity}`).join('|'),
    [cart]
  );

  useEffect(() => {
    if (prevCartSigRef.current === null) {
      prevCartSigRef.current = cartQuantitySig;
      return;
    }
    if (prevCartSigRef.current !== cartQuantitySig) {
      prevCartSigRef.current = cartQuantitySig;
      setBarBounceTick((t) => t + 1);
    }
  }, [cartQuantitySig]);

  const [liveNow, setLiveNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => setLiveNow(new Date());
    const timer = setInterval(tick, 15000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const basketStore = STORE_MAP[cartStoreId];
  const liveStatus = evaluateLiveShopStatus(
    basketStore,
    cartStoreOwnership,
    liveNow
  );
  const isOutsideDeliveryArea =
    hasConfirmedLocation &&
    cartStoreServiceability.isDeliveryAvailable === false;
  const effectiveFulfilmentMode: FulfilmentMode =
    !hasConfirmedLocation || isOutsideDeliveryArea
      ? 'self-pickup'
      : fulfilmentMode;

  const summary = useMemo(() => {
    let subtotal = 0;

    const validItems = cart.filter((entry) => {
      const prod = catalogMap[entry.productId];
      return (
        Boolean(prod) &&
        entry.quantity > 0 &&
        !prod.priceUnavailable &&
        prod.price > 0
      );
    });

    const requestedQuantities: Record<string, number> = {};
    for (const entry of validItems) {
      const product = catalogMap[entry.productId];
      const unitCfg = getUnitConfigForStore(product, cartStoreId);
      subtotal += computeLinePrice(entry.quantity, product.price, unitCfg);
      requestedQuantities[entry.productId] = entry.quantity;
    }

    subtotal = Math.round(subtotal * 100) / 100;
    const totalCount = validItems.length;

    const discount =
      subtotal >= basketStore.discountThreshold
        ? basketStore.discountAmount
        : 0;
    const remainingForDiscount = Math.max(
      0,
      Math.round((basketStore.discountThreshold - subtotal) * 100) / 100
    );
    const discountProgress = Math.min(
      100,
      Math.round((subtotal / basketStore.discountThreshold) * 100)
    );

    const activeFulfilment =
      FULFILMENT_OPTIONS.find((f) => f.id === effectiveFulfilmentMode) ??
      FULFILMENT_OPTIONS[0];
    const deliveryFee = totalCount > 0 ? activeFulfilment.fee : 0;
    const taxAmount = 0; // Kirana shelf prices are MRP / GST-inclusive
    const grandTotal =
      Math.round(
        Math.max(0, subtotal - discount + deliveryFee + taxAmount) * 100
      ) / 100;

    // Prevent ordering unavailable items or quantities exceeding live shop base-unit stock
    const insufficientItems = validItems.filter((c) => {
      const available = Boolean(stockMatrix[c.productId]?.[cartStoreId]);
      const availQty = getStockQty(c.productId, cartStoreId);
      return !available || availQty < c.quantity;
    });

    // KiranaSetu Rule: Recommend another nearby shop ONLY if that single shop can fulfil 100% of items & quantities
    const completeAlternativeShops =
      insufficientItems.length > 0
        ? findCompleteFulfilmentShops(
            validItems.map((c) => c.productId),
            cartStoreId,
            stockMatrix,
            storeDistances,
            requestedQuantities,
            getStockQty
          )
        : [];

    return {
      validItems,
      totalCount,
      subtotal,
      discount,
      remainingForDiscount,
      discountProgress,
      deliveryFee,
      taxAmount,
      grandTotal,
      insufficientItems,
      completeAlternativeShops,
    };
  }, [
    cart,
    cartStoreId,
    catalogMap,
    basketStore,
    effectiveFulfilmentMode,
    stockMatrix,
    getStockQty,
    getUnitConfigForStore,
    storeDistances,
  ]);

  const bestCompleteAltShop = summary.completeAlternativeShops[0] ?? null;

  // Stable unique order reference per active basket so QR `tr`/`tn` matches the submitted order exactly
  const basketFingerprint = useMemo(
    () =>
      `${cartStoreId}|${effectiveFulfilmentMode}|${summary.grandTotal}|${cartQuantitySig}`,
    [cartStoreId, effectiveFulfilmentMode, summary.grandTotal, cartQuantitySig]
  );

  const [draftOrderRef, setDraftOrderRef] = useState<string>(() =>
    generateUniqueOrderNumber()
  );
  const lastFingerprintRef = useRef<string>(basketFingerprint);

  useEffect(() => {
    if (lastFingerprintRef.current !== basketFingerprint) {
      lastFingerprintRef.current = basketFingerprint;
      setDraftOrderRef(generateUniqueOrderNumber());
    }
  }, [basketFingerprint]);

  // Configurable Merchant UPI details strictly from Firestore /shops/{shopId} (never fabricated)
  const merchantUpiId = (cartStoreOwnership?.merchantUpiId ?? '').trim();
  const hasMerchantUpi = isValidMerchantUpiId(merchantUpiId);
  const merchantDisplayName =
    (cartStoreOwnership?.merchantUpiName ?? '').trim() || basketStore.nameEn;

  const upiPaymentUri = useMemo(() => {
    if (!hasMerchantUpi || summary.grandTotal <= 0) return null;
    try {
      return buildUpiPaymentUri({
        merchantUpiId,
        merchantName: merchantDisplayName,
        amount: summary.grandTotal,
        orderRef: draftOrderRef,
        note: `KiranaSetu Order ${draftOrderRef}`,
      });
    } catch {
      return null;
    }
  }, [hasMerchantUpi, merchantUpiId, merchantDisplayName, summary.grandTotal, draftOrderRef]);

  const selectedAppDeepLink = useMemo(() => {
    if (!hasMerchantUpi || summary.grandTotal <= 0) return null;
    try {
      return buildUpiAppDeepLink(
        upiChannel,
        {
          merchantUpiId,
          merchantName: merchantDisplayName,
          amount: summary.grandTotal,
          orderRef: draftOrderRef,
          note: `KiranaSetu Order ${draftOrderRef}`,
        },
        { isIos: deviceInfo.isIos }
      );
    } catch {
      return upiPaymentUri;
    }
  }, [
    hasMerchantUpi,
    upiChannel,
    merchantUpiId,
    merchantDisplayName,
    summary.grandTotal,
    draftOrderRef,
    deviceInfo.isIos,
    upiPaymentUri,
  ]);

  useEffect(() => {
    setUpiLaunchNotice(null);
  }, [upiPaymentUri, upiChannel, paymentMethod]);

  const shouldRenderQr =
    isDrawerOpen &&
    paymentMethod === 'UPI' &&
    Boolean(upiPaymentUri) &&
    (!deviceInfo.isMobile || showQrOnMobile);

  // Generate dynamic scannable UPI QR code whenever drawer is open & URI updates (clears stale QR immediately)
  useEffect(() => {
    if (!shouldRenderQr || !upiPaymentUri) {
      setQrDataUrl(null);
      setQrLoading(false);
      return;
    }
    let cancelled = false;
    setQrDataUrl(null);
    setQrLoading(true);
    generateUpiQrDataUrl(upiPaymentUri)
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      })
      .finally(() => {
        if (!cancelled) setQrLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldRenderQr, upiPaymentUri]);

  const handleSelectScreenshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const mime = (file.type || '').toLowerCase();
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) {
      setFormError(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು JPG, PNG ಅಥವಾ WEBP ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಆಯ್ಕೆಮಾಡಿ.'
          : 'Please choose a JPG, PNG, or WEBP payment screenshot.'
      );
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setFormError(
        lang === 'kn'
          ? 'ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಗಾತ್ರ 4 MB ಗಿಂತ ಕಡಿಮೆ ಇರಬೇಕು.'
          : 'Payment screenshot must be under 4 MB.'
      );
      return;
    }
    setFormError(null);
    if (screenshotPreviewUrl) {
      URL.revokeObjectURL(screenshotPreviewUrl);
    }
    setScreenshotFile(file);
    setScreenshotPreviewUrl(URL.createObjectURL(file));
  };

  const clearScreenshot = () => {
    if (screenshotPreviewUrl) {
      URL.revokeObjectURL(screenshotPreviewUrl);
    }
    setScreenshotFile(null);
    setScreenshotPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCopyMerchantUpi = () => {
    if (!merchantUpiId || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    void navigator.clipboard.writeText(merchantUpiId);
    setCopiedMerchantUpi(true);
    setTimeout(() => setCopiedMerchantUpi(false), 1800);
  };

  const buildOrderItems = (): KiranaOrderItem[] =>
    summary.validItems.map((entry) => {
      const product = catalogMap[entry.productId];
      const unitCfg = getUnitConfigForStore(product, cartStoreId);
      const lineTotal = computeLinePrice(entry.quantity, product.price, unitCfg);
      return {
        productId: product.id,
        nameEn: product.nameEn,
        nameKn: product.nameKn,
        unitEn: product.unitEn,
        image: product.image,
        quantity: entry.quantity,
        baseUnit: unitCfg.baseUnit,
        quantityLabel: formatBaseQty(entry.quantity, unitCfg, 'en'),
        unitPrice: product.price,
        priceUnitBaseQty: unitCfg.priceUnitBaseQty,
        lineTotal,
      };
    });

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (summary.validItems.length === 0 || summary.subtotal <= 0) {
      setFormError(
        lang === 'kn'
          ? 'ಚೆಕ್‌ಔಟ್ ಮಾಡಲು ಬೆಲೆ ನಿಗದಿಯಾದ ವಸ್ತುಗಳನ್ನು ಬುಟ್ಟಿಗೆ ಸೇರಿಸಿ.'
          : 'Please add priced items to your basket before placing an order.'
      );
      return;
    }

    if (summary.insufficientItems.length > 0) {
      setFormError(
        lang === 'kn'
          ? 'ಲಭ್ಯವಿರುವ ಸ್ಟಾಕ್‌ಗಿಂತ ಹೆಚ್ಚಿನ ಪ್ರಮಾಣ ಅಥವಾ ಸ್ಟಾಕ್ ಇಲ್ಲದ ವಸ್ತುಗಳಿವೆ. ದಯವಿಟ್ಟು ಸರಿಪಡಿಸಿ ಅಥವಾ ಸಂಪೂರ್ಣ ಬುಟ್ಟಿಯನ್ನು ಪೂರೈಸುವ ಅಂಗಡಿಗೆ ಬದಲಿಸಿ.'
          : 'Some items exceed available stock or are out of stock. Please adjust quantities or switch your entire basket to a shop with full stock.'
      );
      return;
    }

    if (fulfilmentMode === 'shop-delivery' && isOutsideDeliveryArea) {
      setFormError(
        lang === 'kn'
          ? `ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ: ${basketStore.nameKn} ಗರಿಷ್ಠ ${cartStoreServiceability.maxDeliveryRadiusKm} km ವರೆಗೆ ಮಾತ್ರ ವಿತರಿಸುತ್ತದೆ. ದಯವಿಟ್ಟು ಸ್ವಯಂ ಪಿಕಪ್ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ವಿಳಾಸ ಬದಲಿಸಿ.`
          : `Outside Delivery Area: ${basketStore.nameEn} delivers within ${cartStoreServiceability.maxDeliveryRadiusKm} km (your location is ${cartStoreServiceability.distanceKm} km away). Please select Self Pickup or update your location.`
      );
      return;
    }

    if (fulfilmentMode === 'shop-delivery' && !hasConfirmedLocation) {
      setFormError(
        lang === 'kn'
          ? 'ಅಂಗಡಿ ವಿತರಣೆಗಾಗಿ ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ GPS ಸ್ಥಳ ಅಥವಾ ಉಳಿಸಿದ ವಿಳಾಸವನ್ನು ದೃಢೀಕರಿಸಿ, ಅಥವಾ ಸ್ವಯಂ ಪಿಕಪ್ ಆಯ್ಕೆಮಾಡಿ.'
          : 'Please confirm your GPS location or saved address to verify Shop Delivery eligibility, or choose Self Pickup.'
      );
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      setFormError(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ಫೋನ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ.'
          : 'Please enter your name and mobile number.'
      );
      return;
    }

    if (customerPhone.trim().length < 6) {
      setFormError(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ಕನಿಷ್ಠ 6 ಅಂಕಿಗಳ ಮಾನ್ಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.'
          : 'Please enter a valid mobile number (at least 6 digits).'
      );
      return;
    }

    if (effectiveFulfilmentMode !== 'self-pickup' && customerAddress.trim().length < 3) {
      setFormError(
        lang === 'kn'
          ? 'ವಿತರಣೆಗಾಗಿ ದಯವಿಟ್ಟು ಸಂಪೂರ್ಣ ವಿಳಾಸ ನಮೂದಿಸಿ.'
          : 'Please enter your delivery address.'
      );
      return;
    }

    if (!user) {
      setFormError(
        lang === 'kn'
          ? 'ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಖಾತೆಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.'
          : 'Please sign in with your account to confirm and track your order.'
      );
      return;
    }

    if (paymentMethod === 'UPI') {
      if (!hasMerchantUpi) {
        setFormError(
          lang === 'kn'
            ? 'ಈ ಅಂಗಡಿಗೆ ಇನ್ನೂ UPI ID ಹೊಂದಿಸಲಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ನಗದು (Cash on Delivery) ಆಯ್ಕೆಮಾಡಿ.'
            : 'This shop has not configured a Merchant UPI ID yet. Please choose Cash on Delivery to place your order.'
        );
        return;
      }
      if (!isValidUtrNumber(utrInput)) {
        setFormError(
          lang === 'kn'
            ? 'ದಯವಿಟ್ಟು ಮಾನ್ಯವಾದ UPI ವಹಿವಾಟು ಸಂಖ್ಯೆ (UTR — ಸಾಮಾನ್ಯವಾಗಿ 12 ಅಂಕಿಗಳು) ನಮೂದಿಸಿ.'
            : 'Please enter a valid UPI Transaction Reference Number (UTR — typically 12 digits shown in your UPI app).'
        );
        return;
      }
    }

    setFormError(null);
    setSubmitting(true);

    try {
      const orderItems = buildOrderItems();
      const resolvedAddress =
        effectiveFulfilmentMode === 'self-pickup'
          ? 'Self Pickup at Shop Counter'
          : customerAddress.trim();
      const resolvedEmail = user.email || customerProfile.email || undefined;
      const placedAt = new Date().toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      // ── Option 2: Cash on Delivery (Immediate Confirmation + Atomic Stock Deduction) ──
      if (paymentMethod === 'COD' || paymentMethod === 'Cash on Delivery') {
        setSubmittingPhase('saving');
        const placed = await placeTrackedOrder({
          storeId: cartStoreId,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: resolvedEmail,
          customerAddress: resolvedAddress,
          fulfilmentMode: effectiveFulfilmentMode,
          paymentMethod: 'COD',
          items: orderItems,
          subtotal: summary.subtotal,
          discount: summary.discount,
          deliveryFee: summary.deliveryFee,
          grandTotal: summary.grandTotal,
        });

        setDraftOrderRef(generateUniqueOrderNumber());
        onPlaceOrder({
          id: placed.orderId,
          orderNumber: placed.orderNumber,
          placedAt,
          fulfilmentMode: effectiveFulfilmentMode,
          paymentMethod: 'COD',
          paymentStatus: 'Pending',
          status: 'Order Confirmed',
          storeId: cartStoreId,
          totalItems: summary.totalCount,
          subtotal: summary.subtotal,
          discount: summary.discount,
          deliveryFee: summary.deliveryFee,
          grandTotal: summary.grandTotal,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: resolvedEmail,
          customerAddress: resolvedAddress,
        });
        return;
      }

      // ── Option 1: UPI QR Code Payment (Submit UTR + Optional Proof → Awaiting Verification) ──
      let uploadedProofUrl: string | undefined;
      if (screenshotFile) {
        setSubmittingPhase('uploading');
        const idToken = await user.getIdToken();
        uploadedProofUrl = await uploadPaymentScreenshot(idToken, screenshotFile);
      }

      setSubmittingPhase('saving');
      const placedUpi = await placeUpiQrOrderWithUtr({
        orderNumber: draftOrderRef,
        storeId: cartStoreId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: resolvedEmail,
        customerAddress: resolvedAddress,
        fulfilmentMode: effectiveFulfilmentMode,
        paymentChannel: upiChannel,
        merchantUpiId,
        utrNumber: utrInput,
        paymentScreenshotUrl: uploadedProofUrl,
        items: orderItems,
        subtotal: summary.subtotal,
        discount: summary.discount,
        deliveryFee: summary.deliveryFee,
        grandTotal: summary.grandTotal,
      });

      setUtrInput('');
      clearScreenshot();
      setDraftOrderRef(generateUniqueOrderNumber());

      onPlaceOrder({
        id: placedUpi.orderId,
        orderNumber: placedUpi.orderNumber,
        placedAt,
        fulfilmentMode: effectiveFulfilmentMode,
        paymentMethod: 'UPI',
        paymentChannel: upiChannel,
        paymentStatus: 'Awaiting Verification',
        merchantUpiId,
        utrNumber: placedUpi.utrNumber,
        transactionId: placedUpi.utrNumber,
        paymentScreenshotUrl: uploadedProofUrl,
        status: 'Awaiting Payment Verification',
        storeId: cartStoreId,
        totalItems: summary.totalCount,
        subtotal: summary.subtotal,
        discount: summary.discount,
        deliveryFee: summary.deliveryFee,
        grandTotal: summary.grandTotal,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: resolvedEmail,
        customerAddress: resolvedAddress,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Could not submit your order. Please try again.';
      let displayMsg = rawMsg;
      if (rawMsg.startsWith('{') && rawMsg.includes('"error"')) {
        displayMsg =
          lang === 'kn'
            ? 'ಆರ್ಡರ್ ಸಲ್ಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
            : 'Could not complete your order. Please check your details and try again.';
      }
      setFormError(displayMsg);
    } finally {
      setSubmitting(false);
      setSubmittingPhase('idle');
    }
  };

  const normalizedUtrPreview = normalizeUtrNumber(utrInput);
  const isCodSelected =
    paymentMethod === 'COD' || paymentMethod === 'Cash on Delivery';

  return (
    <>
      {/* Floating Light Bottom Basket Bar (Exact Preserved Design) */}
      {summary.totalCount > 0 && !isDrawerOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 px-4">
          <div className="pointer-events-auto mx-auto flex max-w-3xl flex-col gap-2.5 rounded-2xl border border-[#E4DEC9] bg-white/96 p-3.5 shadow-[0_14px_38px_-12px_rgba(31,36,31,0.18)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
            {/* Left: Count + Subtotal + Progress */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: basketStore.washHex,
                  borderColor: basketStore.borderHex,
                  color: basketStore.accentHex,
                }}
              >
                <ShoppingBasket
                  key={barBounceTick}
                  className={`h-5 w-5 ${
                    barBounceTick > 0 ? 'animate-basket-badge-bounce' : ''
                  }`}
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                  <span className="font-semibold text-[#1F241F] tabular-nums">
                    {summary.totalCount}{' '}
                    {lang === 'kn'
                      ? 'ವಸ್ತುಗಳು'
                      : summary.totalCount === 1
                        ? 'item'
                        : 'items'}
                  </span>
                  <span className="text-[#C8C2B5]">•</span>
                  <span className="font-bold text-[#1F241F] tabular-nums">
                    ₹
                    {Math.round((summary.subtotal - summary.discount) * 100) /
                      100}
                  </span>
                  <span
                    className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: basketStore.washHex,
                      color: basketStore.accentHex,
                    }}
                  >
                    {lang === 'kn' ? basketStore.nameKn : basketStore.nameEn}
                  </span>
                  {summary.discount > 0 && (
                    <span className="rounded-md bg-[#EAF5EE] px-1.5 py-0.5 text-[11px] font-semibold text-[#236B48] tabular-nums">
                      {lang === 'kn'
                        ? `₹${summary.discount} ಉಳಿತಾಯ`
                        : `Saved ₹${summary.discount}`}
                    </span>
                  )}
                </div>

                {/* Slim Discount Progress Bar */}
                <div className="mt-1.5 flex items-center gap-2.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EFEAE0]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${summary.discountProgress}%`,
                        backgroundColor: basketStore.accentHex,
                      }}
                    />
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-[#646962] tabular-nums">
                    {summary.remainingForDiscount === 0 && summary.subtotal > 0
                      ? lang === 'kn'
                        ? `₹${basketStore.discountAmount} ರಿಯಾಯಿತಿ ಅನ್ವಯ!`
                        : `₹${basketStore.discountAmount} off unlocked`
                      : lang === 'kn'
                        ? `₹${summary.remainingForDiscount} ಬಾಕಿ`
                        : `₹${summary.remainingForDiscount} to ₹${basketStore.discountAmount} off`}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Open Basket Drawer CTA */}
            <button
              type="button"
              onClick={onOpenDrawer}
              className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ backgroundColor: basketStore.accentHex }}
            >
              <span>{lang === 'kn' ? 'ಬುಟ್ಟಿ ತೆರೆಯಿರಿ' : 'Review Basket'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Slide-Over Basket Drawer */}
      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#1F241F]/25 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Grocery Basket Drawer"
          onClick={onCloseDrawer}
        >
          <aside
            className="flex h-full w-full max-w-md flex-col border-l border-[#ECE7DC] bg-[#FCFBF7] shadow-[-16px_0_40px_-16px_rgba(31,36,31,0.2)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-[#ECE7DC] bg-white px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F241F]">
                  {lang === 'kn' ? 'ನಿಮ್ಮ ದಿನಸಿ ಬುಟ್ಟಿ' : 'Your Kirana Basket'}
                </h2>
                <p className="text-xs text-[#646962] tabular-nums">
                  {summary.totalCount > 0
                    ? `${lang === 'kn' ? basketStore.nameKn : basketStore.nameEn} • ${summary.totalCount} ${
                        lang === 'kn'
                          ? 'ವಸ್ತುಗಳು'
                          : summary.totalCount === 1
                            ? 'item'
                            : 'items'
                      }`
                    : lang === 'kn'
                      ? 'ಬುಟ್ಟಿ ಖಾಲಿಯಾಗಿದೆ'
                      : 'Basket is empty'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {summary.totalCount > 0 && !lastOrder && (
                  <button
                    type="button"
                    onClick={onClearCart}
                    title="Clear basket"
                    className="rounded-full p-2 text-[#7A7E77] transition-colors hover:bg-[#F8F5EE] hover:text-[#B84A27] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseDrawer}
                  aria-label="Close basket drawer"
                  className="rounded-full border border-[#ECE7DC] bg-[#FCFBF7] p-2 text-[#4E534D] hover:bg-[#F8F5EE] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Drawer Scrollable Content */}
            <div className="flex-1 overflow-y-auto px-5 py-4 soft-scroll">
              {lastOrder ? (
                /* Order Receipt Card (Distinct UPI Awaiting Verification vs COD Confirmed) */
                <div
                  className={`rounded-2xl border bg-white p-5 ${
                    lastOrder.paymentStatus === 'Awaiting Verification'
                      ? 'border-[#EED9B7]'
                      : 'border-[#CEE6D7]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                        lastOrder.paymentStatus === 'Awaiting Verification'
                          ? 'bg-[#FEF5E2] text-[#A4680D]'
                          : 'bg-[#EAF5EE] text-[#236B48]'
                      }`}
                    >
                      {lastOrder.paymentStatus === 'Awaiting Verification' ? (
                        <Clock className="h-6 w-6" />
                      ) : (
                        <CheckCircle2 className="h-6 w-6" />
                      )}
                    </span>
                    <div>
                      <p
                        className={`text-xs font-semibold uppercase tracking-wider ${
                          lastOrder.paymentStatus === 'Awaiting Verification'
                            ? 'text-[#A4680D]'
                            : 'text-[#236B48]'
                        }`}
                      >
                        {lastOrder.paymentStatus === 'Awaiting Verification'
                          ? lang === 'kn'
                            ? 'UPI ಪಾವತಿ ಸಲ್ಲಿಸಲಾಗಿದೆ • ಪರಿಶೀಲನೆ ಬಾಕಿಯಿದೆ'
                            : 'Payment Submitted • Awaiting Verification'
                          : lang === 'kn'
                            ? 'ಆರ್ಡರ್ ದೃಢಪಟ್ಟಿದೆ • ನಗದು (COD)'
                            : 'Order Confirmed • Cash on Delivery'}
                      </p>
                      <h3 className="font-display text-lg font-semibold text-[#1F241F] tabular-nums">
                        {lastOrder.orderNumber}
                      </h3>
                      <p className="text-[11px] text-[#5F645E]">
                        {lastOrder.placedAt}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-[#585D57]">
                    {lastOrder.paymentStatus === 'Awaiting Verification'
                      ? lang === 'kn'
                        ? `ನಿಮ್ಮ UPI ವಹಿವಾಟು ಸಂಖ್ಯೆ (UTR) ಅನ್ನು ${STORE_MAP[lastOrder.storeId].nameKn} ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ. ಅಂಗಡಿ ಮಾಲೀಕರು ಪಾವತಿಯನ್ನು ಪರಿಶೀಲಿಸಿದ ತಕ್ಷಣ ನಿಮ್ಮ ಆರ್ಡರ್ ದೃಢಪಡುತ್ತದೆ.`
                        : `Your UPI payment reference has been sent to ${STORE_MAP[lastOrder.storeId].nameEn}. Your order will automatically move to Confirmed as soon as the shop owner verifies receipt of funds.`
                      : lang === 'kn'
                        ? `ನಿಮ್ಮ Cash on Delivery ಆರ್ಡರ್ ಅನ್ನು ${STORE_MAP[lastOrder.storeId].nameKn} ನಲ್ಲಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ. ವಿತರಣೆ ಅಥವಾ ಪಿಕಪ್ ಸಮಯದಲ್ಲಿ ನಗದು ಪಾವತಿಸಿ.`
                        : `Your Cash on Delivery order is confirmed with ${STORE_MAP[lastOrder.storeId].nameEn}. Pay cash at delivery or shop pickup counter and track every stage live.`}
                  </p>

                  <div className="mt-4 space-y-2 rounded-xl bg-[#F8F5EE] p-3.5 text-xs text-[#3C413B]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7069]">
                        {lang === 'kn' ? 'ಗ್ರಾಹಕರು' : 'Customer'}
                      </span>
                      <span className="font-semibold text-right">
                        {lastOrder.customerName} ({lastOrder.customerPhone})
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7069]">
                        {lang === 'kn' ? 'ವಿತರಣಾ ವಿಧಾನ' : 'Fulfilment'}
                      </span>
                      <span className="font-semibold">
                        {
                          FULFILMENT_OPTIONS.find(
                            (f) => f.id === lastOrder.fulfilmentMode
                          )?.[lang === 'kn' ? 'labelKn' : 'labelEn']
                        }
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7069]">
                        {lang === 'kn' ? 'ಪಾವತಿ ವಿಧಾನ' : 'Payment Method'}
                      </span>
                      <span className="font-semibold text-right">
                        {lastOrder.paymentMethod === 'COD'
                          ? 'Cash on Delivery (COD)'
                          : `UPI QR (${lastOrder.paymentChannel || 'UPI'})`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6B7069]">
                        {lang === 'kn' ? 'ಪಾವತಿ ಸ್ಥಿತಿ' : 'Payment Status'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                          lastOrder.paymentStatus === 'Payment Verified' ||
                          lastOrder.paymentStatus === 'Paid'
                            ? 'bg-[#EAF5EE] text-[#1E5C3E]'
                            : lastOrder.paymentStatus === 'Payment Rejected'
                              ? 'bg-[#FDF0EB] text-[#B84A27]'
                              : 'bg-[#FEF5E2] text-[#8E5B0C]'
                        }`}
                      >
                        {lastOrder.paymentStatus}
                      </span>
                    </div>
                    {lastOrder.utrNumber && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#6B7069]">
                          {lang === 'kn' ? 'UTR ಸಂಖ್ಯೆ' : 'UTR Reference'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#1F241F]">
                          <span className="max-w-[165px] truncate">
                            {lastOrder.utrNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                typeof navigator !== 'undefined' &&
                                navigator.clipboard &&
                                lastOrder.utrNumber
                              ) {
                                void navigator.clipboard.writeText(
                                  lastOrder.utrNumber
                                );
                                setCopiedUtrReceipt(true);
                                setTimeout(
                                  () => setCopiedUtrReceipt(false),
                                  1800
                                );
                              }
                            }}
                            title="Copy UTR Number"
                            className="rounded border border-[#E5DFD3] bg-white p-1 text-[#555A54] hover:text-[#1F241F] cursor-pointer"
                          >
                            {copiedUtrReceipt ? (
                              <Check className="h-3 w-3 text-[#236B48]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </span>
                      </div>
                    )}
                    {lastOrder.merchantUpiId && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#6B7069]">
                          {lang === 'kn' ? 'ಅಂಗಡಿ UPI ID' : 'Paid To UPI ID'}
                        </span>
                        <span className="font-mono text-[11px] font-medium">
                          {lastOrder.merchantUpiId}
                        </span>
                      </div>
                    )}
                    {lastOrder.paymentScreenshotUrl && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#6B7069]">
                          {lang === 'kn' ? 'ಪಾವತಿ ಪುರಾವೆ' : 'Payment Proof'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF5EE] px-2 py-0.5 text-[10.5px] font-semibold text-[#1E5C3E]">
                          <Check className="h-3 w-3" />
                          <span>
                            {lang === 'kn'
                              ? 'ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಲಗತ್ತಿಸಲಾಗಿದೆ'
                              : 'Screenshot Attached'}
                          </span>
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7069]">
                        {lang === 'kn' ? 'ಆರ್ಡರ್ ಸ್ಥಿತಿ' : 'Order Status'}
                      </span>
                      <span className="font-semibold text-[#1F241F]">
                        {lastOrder.status}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E6DFD1] pt-2 text-sm font-bold text-[#1F241F] tabular-nums">
                      <span>
                        {lastOrder.paymentMethod === 'UPI'
                          ? lang === 'kn'
                            ? 'ಸಲ್ಲಿಸಿದ ಮೊತ್ತ'
                            : 'Amount Submitted'
                          : lang === 'kn'
                            ? 'ಪಾವತಿಸಬೇಕಾದ ನಗದು'
                            : 'Cash Payable'}
                      </span>
                      <span>₹{lastOrder.grandTotal}</span>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDismissLastOrder();
                        onCloseDrawer();
                        onOpenCustomerOrders();
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#236B48] py-2.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      <span>
                        {lang === 'kn'
                          ? 'ಆರ್ಡರ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ'
                          : 'Track Order Live'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDismissLastOrder();
                        onCloseDrawer();
                      }}
                      className="w-full rounded-xl border border-[#ECE7DC] bg-[#F8F5EE] py-2.5 text-xs font-semibold text-[#1F241F] hover:bg-[#EFEAE0] cursor-pointer"
                    >
                      {lang === 'kn'
                        ? 'ಹೊಸ ಖರೀದಿ ಮುಂದುವರಿಸಿ'
                        : 'Continue Shopping'}
                    </button>
                  </div>
                </div>
              ) : summary.totalCount === 0 ? (
                /* Empty Basket State */
                <div className="flex flex-col items-center justify-center rounded-2xl border border-[#ECE7DC] bg-white px-6 py-14 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF7F0] text-[#8E938B]">
                    <ShoppingBasket className="h-6 w-6" />
                  </span>
                  <h3 className="font-display mt-3 text-lg font-semibold text-[#1F241F]">
                    {lang === 'kn'
                      ? 'ನಿಮ್ಮ ಬುಟ್ಟಿ ಇನ್ನೂ ಖಾಲಿಯಾಗಿದೆ'
                      : 'Your courtyard basket is empty'}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#666B64]">
                    {lang === 'kn'
                      ? 'ನಿಮ್ಮ ಆಯ್ಕೆಯ ಅಂಗಡಿಯಿಂದ ದಿನಸಿ ಸೇರಿಸಿ ಅಥವಾ ಧ್ವನಿ/ಚಿತ್ರ ಚೀಟಿ ಬಳಸಿ.'
                      : 'Add daily staples from your chosen shop or use Voice / Photo Chitha.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Whole-Basket Single-Shop Fallback Warning */}
                  {summary.insufficientItems.length > 0 && (
                    <div className="rounded-2xl border border-[#F2D4C8] bg-[#FDF0EB] p-3.5">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A27]" />
                        <div className="flex-1 text-xs">
                          <p className="font-semibold text-[#8E3519]">
                            {lang === 'kn'
                              ? `${summary.insufficientItems.length} ವಸ್ತುಗಳಿಗೆ ಸಾಕಷ್ಟು ಸ್ಟಾಕ್ ಇಲ್ಲ`
                              : `${summary.insufficientItems.length} item${
                                  summary.insufficientItems.length > 1
                                    ? 's'
                                    : ''
                                } unavailable or exceeds stock at ${basketStore.nameEn}`}
                          </p>
                          {bestCompleteAltShop ? (
                            <>
                              <p className="mt-1 text-[#7A4432]">
                                {lang === 'kn'
                                  ? `${bestCompleteAltShop.nameKn} (${storeDistances[bestCompleteAltShop.id]} km) ನಿಮ್ಮ ಸಂಪೂರ್ಣ ಬುಟ್ಟಿಯನ್ನು ಒಂದೇ ಅಂಗಡಿಯಲ್ಲಿ ಪೂರೈಸಬಲ್ಲದು.`
                                  : `${bestCompleteAltShop.nameEn} (${storeDistances[bestCompleteAltShop.id]} km) has 100% of your basket & weights in stock.`}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  onSwitchEntireBasketToShop(
                                    bestCompleteAltShop.id
                                  )
                                }
                                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                style={{
                                  backgroundColor:
                                    bestCompleteAltShop.accentHex,
                                }}
                              >
                                <Store className="h-3.5 w-3.5" />
                                <span>
                                  {lang === 'kn'
                                    ? `ಸಂಪೂರ್ಣ ಬುಟ್ಟಿಯನ್ನು ${bestCompleteAltShop.nameKn} ಗೆ ಬದಲಿಸಿ`
                                    : `Switch Entire Basket to ${bestCompleteAltShop.nameEn}`}
                                </span>
                              </button>
                            </>
                          ) : (
                            <p className="mt-1 text-[#7A4432]">
                              {lang === 'kn'
                                ? 'ಒಂದೇ ಹತ್ತಿರದ ಅಂಗಡಿಯಲ್ಲಿ ಎಲ್ಲಾ ವಸ್ತುಗಳು ಲಭ್ಯವಿಲ್ಲ. ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲು ಕೆಳಗಿನ ಪ್ರಮಾಣವನ್ನು ಕಡಿಮೆ ಮಾಡಿ ಅಥವಾ ತೆಗೆದುಹಾಕಿ.'
                                : 'No single nearby shop can fulfil the entire basket right now. Adjust weights/quantities or remove unavailable item(s) below without splitting your order.'}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Single Selected Store Basket Card */}
                  <div className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white">
                    <div
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                      style={{ backgroundColor: basketStore.washHex }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-display flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-xs font-bold"
                          style={{ color: basketStore.accentHex }}
                        >
                          {basketStore.monogram}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-xs font-semibold text-[#1F241F]">
                              {lang === 'kn'
                                ? basketStore.nameKn
                                : basketStore.nameEn}
                            </p>
                            <span
                              data-testid={`basket-live-status-${basketStore.id}`}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                                liveStatus.isOpen
                                  ? 'bg-[#EAF5EE] text-[#1D5A3C]'
                                  : 'bg-[#FDF0EB] text-[#A23B1D]'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  liveStatus.isOpen
                                    ? 'bg-[#236B48] animate-pulse'
                                    : 'bg-[#B84A27]'
                                }`}
                              />
                              LIVE {liveStatus.isOpen ? 'OPEN' : 'CLOSED'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#555A54] tabular-nums">
                            {hasConfirmedLocation
                              ? `${storeDistances[basketStore.id]} km • `
                              : `${lang === 'kn' ? basketStore.areaKn : basketStore.areaEn} • `}
                            {lang === 'kn'
                              ? liveStatus.formattedHoursKn
                              : liveStatus.formattedHoursEn}
                          </p>
                        </div>
                      </div>

                      <span
                        className="text-xs font-bold tabular-nums shrink-0"
                        style={{ color: basketStore.accentHex }}
                      >
                        ₹{summary.subtotal}
                      </span>
                    </div>

                    {!liveStatus.isOpen && (
                      <div className="flex items-center gap-2 border-b border-[#F2D4C8] bg-[#FDF0EB] px-3.5 py-2 text-[11px] font-medium text-[#8E3519]">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[#B84A27]" />
                        <span>
                          {lang === 'kn'
                            ? `ಈ ಅಂಗಡಿ ಪ್ರಸ್ತುತ ಮುಚ್ಚಲಾಗಿದೆ (ಸಮಯ: ${liveStatus.formattedHoursKn}). ತೆರೆದಾಗ ಪೂರೈಸಲಾಗುತ್ತದೆ.`
                            : `Shop is currently closed (Hours: ${liveStatus.formattedHoursEn}). Orders placed now will be queued for opening.`}
                        </span>
                      </div>
                    )}

                    {/* Discount status strip */}
                    <div className="border-b border-[#F2EDE3] bg-[#FCFBF7] px-3.5 py-1.5 text-[11px] font-medium text-[#5F645E] tabular-nums">
                      {summary.discount > 0 ? (
                        <span
                          className="font-semibold"
                          style={{ color: basketStore.accentHex }}
                        >
                          ✓{' '}
                          {lang === 'kn'
                            ? `₹${summary.discount} ರಿಯಾಯಿತಿ ಅನ್ವಯವಾಗಿದೆ`
                            : `₹${summary.discount} basket discount applied`}
                        </span>
                      ) : (
                        <span>
                          {lang === 'kn'
                            ? `₹${basketStore.discountAmount} ಉಳಿಸಲು ಈ ಅಂಗಡಿಯಲ್ಲಿ ₹${summary.remainingForDiscount} ಸೇರಿಸಿ`
                            : `Add ₹${summary.remainingForDiscount} more at this shop for ₹${basketStore.discountAmount} off`}
                        </span>
                      )}
                    </div>

                    <ul className="divide-y divide-[#F4EFE6] px-3.5">
                      {summary.validItems.map((entry) => {
                        const product = catalogMap[entry.productId];
                        if (!product) return null;
                        const unitCfg = getUnitConfigForStore(
                          product,
                          cartStoreId
                        );
                        const availQty = getStockQty(
                          entry.productId,
                          cartStoreId
                        );
                        const inStock =
                          Boolean(
                            stockMatrix[entry.productId]?.[cartStoreId]
                          ) && availQty >= unitCfg.minOrderBaseQty;
                        const exceedsStock =
                          inStock && entry.quantity > availQty;
                        const atMaxStock =
                          entry.quantity + unitCfg.stepBaseQty > availQty;
                        const lineTotal = computeLinePrice(
                          entry.quantity,
                          product.price,
                          unitCfg
                        );
                        const qtyLabel = formatBaseQty(
                          entry.quantity,
                          unitCfg,
                          lang
                        );
                        const availLabel = formatBaseQty(
                          availQty,
                          unitCfg,
                          lang
                        );

                        return (
                          <li
                            key={entry.productId}
                            className="flex items-center justify-between gap-2.5 py-3"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#F0EBE1] bg-white p-1.5">
                                <ProductImage
                                  src={product.image}
                                  alt={product.nameEn}
                                  fallbackIconClassName="h-5 w-5 text-[#9EA29A]"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-[#1F241F]">
                                  {lang === 'kn'
                                    ? product.nameKn
                                    : product.nameEn}
                                </p>
                                <p className="text-[11px] text-[#7A7E77] tabular-nums">
                                  {qtyLabel} •{' '}
                                  {formatPricePerUnit(
                                    product.price,
                                    unitCfg,
                                    lang
                                  )}{' '}
                                  ={' '}
                                  <strong className="text-[#1F241F]">
                                    ₹{lineTotal}
                                  </strong>
                                </p>
                                {!inStock ? (
                                  <p className="text-[10px] font-semibold text-[#B84A27]">
                                    {lang === 'kn'
                                      ? 'ಸ್ಟಾಕ್ ಇಲ್ಲ'
                                      : 'Out of stock'}
                                  </p>
                                ) : exceedsStock ? (
                                  <p className="text-[10px] font-semibold text-[#B84A27] tabular-nums">
                                    {lang === 'kn'
                                      ? `ಕೇವಲ ${availLabel} ಲಭ್ಯವಿದೆ`
                                      : `Only ${availLabel} available in stock`}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="inline-flex items-center rounded-lg border border-[#ECE7DC] bg-[#F8F5EE] p-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateCartQty(
                                    entry.productId,
                                    -unitCfg.stepBaseQty
                                  )
                                }
                                aria-label="Decrease quantity"
                                className="flex h-6 w-6 items-center justify-center rounded-md bg-white text-[#1F241F] cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="min-w-[44px] px-1 text-center text-[11px] font-bold text-[#1F241F] tabular-nums whitespace-nowrap">
                                {qtyLabel}
                              </span>
                              <button
                                type="button"
                                disabled={!inStock || atMaxStock}
                                onClick={() =>
                                  onUpdateCartQty(
                                    entry.productId,
                                    unitCfg.stepBaseQty
                                  )
                                }
                                aria-label="Increase quantity"
                                title={
                                  atMaxStock
                                    ? `Max available stock (${availLabel})`
                                    : undefined
                                }
                                className="flex h-6 w-6 items-center justify-center rounded-md text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                style={{
                                  backgroundColor: basketStore.accentHex,
                                }}
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* Fulfilment Mode Selector (Self Pickup & Shop Delivery) */}
                  <div className="rounded-2xl border border-[#ECE7DC] bg-white p-4">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F241F]">
                        {lang === 'kn'
                          ? 'ವಿತರಣೆ ಅಥವಾ ಸ್ವಯಂ ಪಿಕಪ್ ಆಯ್ಕೆಮಾಡಿ'
                          : 'Choose Self Pickup or Shop Delivery'}
                      </h3>

                      {hasConfirmedLocation ? (
                        cartStoreServiceability.isDeliveryAvailable ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#CEE6D7] bg-[#EAF5EE] px-2 py-0.5 text-[10px] font-semibold text-[#1E5C3E] tabular-nums">
                            <CheckCircle2 className="h-3 w-3 text-[#236B48]" />
                            {lang === 'kn'
                              ? 'ವಿತರಣೆ ಲಭ್ಯವಿದೆ'
                              : 'Delivery Available'}{' '}
                            ({cartStoreServiceability.distanceKm} /{' '}
                            {cartStoreServiceability.maxDeliveryRadiusKm} km)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#F2D4C8] bg-[#FDF0EB] px-2 py-0.5 text-[10px] font-semibold text-[#9E3C1D] tabular-nums">
                            <AlertTriangle className="h-3 w-3 text-[#B84A27]" />
                            {lang === 'kn'
                              ? 'ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ'
                              : 'Outside Delivery Area'}
                          </span>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={onOpenLocationPicker}
                          className="inline-flex items-center gap-1 rounded-md border border-[#DCE6DF] bg-[#EAF5EE] px-2 py-0.5 text-[10px] font-semibold text-[#236B48] hover:bg-[#DCF0E3] cursor-pointer"
                        >
                          <MapPin className="h-3 w-3" />
                          <span>
                            {lang === 'kn'
                              ? 'ಸ್ಥಳ ದೃಢೀಕರಿಸಿ'
                              : 'Confirm Location'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {FULFILMENT_OPTIONS.map((opt) => {
                        const isDeliveryBlocked =
                          opt.id === 'shop-delivery' && isOutsideDeliveryArea;
                        const needsLocationConfirm =
                          opt.id === 'shop-delivery' && !hasConfirmedLocation;
                        const selected =
                          effectiveFulfilmentMode === opt.id &&
                          !isDeliveryBlocked &&
                          !needsLocationConfirm;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isDeliveryBlocked}
                            onClick={() => {
                              if (isDeliveryBlocked) return;
                              if (needsLocationConfirm) {
                                setFormError(
                                  lang === 'kn'
                                    ? 'ಅಂಗಡಿ ವಿತರಣೆ ಪರಿಶೀಲಿಸಲು ದಯವಿಟ್ಟು ಮೊದಲು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ.'
                                    : 'Please select your location first to check if Shop Delivery is available.'
                                );
                                onOpenLocationPicker();
                                return;
                              }
                              setFormError(null);
                              onSelectFulfilment(opt.id);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-all ${
                              isDeliveryBlocked
                                ? 'cursor-not-allowed opacity-55'
                                : 'cursor-pointer'
                            }`}
                            style={
                              selected
                                ? {
                                    borderColor: basketStore.accentHex,
                                    backgroundColor: basketStore.washHex,
                                  }
                                : {
                                    borderColor: '#ECE7DC',
                                    backgroundColor: '#FCFBF7',
                                  }
                            }
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                style={{
                                  color: selected
                                    ? basketStore.accentHex
                                    : '#6B7069',
                                }}
                              >
                                {opt.id === 'self-pickup' ? (
                                  <PackageCheck className="h-4 w-4" />
                                ) : (
                                  <Store className="h-4 w-4" />
                                )}
                              </span>
                              <div>
                                <p className="text-xs font-semibold text-[#1F241F]">
                                  {lang === 'kn' ? opt.labelKn : opt.labelEn}
                                </p>
                                <p className="text-[11px] text-[#666B64]">
                                  {isDeliveryBlocked
                                    ? lang === 'kn'
                                      ? `ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ (ಗರಿಷ್ಠ ${cartStoreServiceability.maxDeliveryRadiusKm} km)`
                                      : `Outside Delivery Area (max ${cartStoreServiceability.maxDeliveryRadiusKm} km)`
                                    : needsLocationConfirm
                                      ? lang === 'kn'
                                        ? 'ವಿತರಣಾ ಲಭ್ಯತೆ ಪರಿಶೀಲಿಸಲು ಮೊದಲು ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ'
                                        : 'Select your location first to check delivery availability'
                                      : lang === 'kn'
                                        ? opt.descKn
                                        : opt.descEn}
                                </p>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-[#1F241F] tabular-nums shrink-0 ml-2">
                              {isDeliveryBlocked
                                ? lang === 'kn'
                                  ? 'ಲಭ್ಯವಿಲ್ಲ'
                                  : 'Unavailable'
                                : needsLocationConfirm
                                  ? lang === 'kn'
                                    ? 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ'
                                    : 'Set Location'
                                  : opt.fee === 0
                                    ? lang === 'kn'
                                      ? 'ಉಚಿತ'
                                      : 'Free'
                                    : `₹${opt.fee}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {isOutsideDeliveryArea && (
                      <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-[11px] text-[#8E3519]">
                        <span className="leading-snug tabular-nums">
                          {lang === 'kn'
                            ? `ವಿತರಣಾ ವ್ಯಾಪ್ತಿಯ ಹೊರಗೆ: ನಿಮ್ಮ ಸ್ಥಳವು ${cartStoreServiceability.distanceKm} km ದೂರದಲ್ಲಿದೆ (ಗರಿಷ್ಠ ${cartStoreServiceability.maxDeliveryRadiusKm} km). ಸ್ವಯಂ ಪಿಕಪ್ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ.`
                            : `Outside Delivery Area: Your location is ${cartStoreServiceability.distanceKm} km away (shop max: ${cartStoreServiceability.maxDeliveryRadiusKm} km). Self Pickup is selected instead, or change your address.`}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenLocationPicker}
                          className="shrink-0 font-semibold underline hover:text-[#66230E] cursor-pointer"
                        >
                          {lang === 'kn' ? 'ಬದಲಿಸಿ' : 'Change'}
                        </button>
                      </div>
                    )}

                    {!hasConfirmedLocation && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#CEE6D7] bg-[#F4FAF6] px-3 py-2 text-[11px] text-[#1E5C3E]">
                        <span className="leading-snug">
                          {lang === 'kn'
                            ? `${basketStore.nameKn} ವಿತರಣೆ ಲಭ್ಯವಿದೆಯೇ ಎಂದು ಪರಿಶೀಲಿಸಲು ಮೊದಲು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆಯ್ಕೆಮಾಡಿ, ಅಥವಾ ಸ್ವಯಂ ಪಿಕಪ್ ಆಯ್ಕೆಮಾಡಿ.`
                            : `Please select your location first to check delivery availability for ${basketStore.nameEn}, or continue with Self Pickup.`}
                        </span>
                        <button
                          type="button"
                          onClick={onOpenLocationPicker}
                          className="shrink-0 font-semibold underline hover:text-[#15422B] cursor-pointer"
                        >
                          {lang === 'kn' ? 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ' : 'Select Location'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Customer Contact & Payment Method Form (UPI QR Code + Cash on Delivery) */}
                  <form
                    id="kirana-checkout-form"
                    onSubmit={handleCheckoutSubmit}
                    className="rounded-2xl border border-[#ECE7DC] bg-white p-4 space-y-3.5"
                  >
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F241F]">
                      {lang === 'kn'
                        ? 'ಪಾವತಿ ವಿಧಾನ ಆಯ್ಕೆಮಾಡಿ'
                        : 'Select Payment Method'}
                    </h3>

                    {/* Two Clean Highlighted Payment Method Cards */}
                    <div className="space-y-2">
                      {/* Option 1: UPI QR Code Payment */}
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('UPI');
                          setFormError(null);
                        }}
                        className="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer"
                        style={
                          paymentMethod === 'UPI'
                            ? {
                                borderColor: basketStore.accentHex,
                                backgroundColor: basketStore.washHex,
                                boxShadow: `0 0 0 1px ${basketStore.accentHex}`,
                              }
                            : {
                                borderColor: '#ECE7DC',
                                backgroundColor: '#FCFBF7',
                              }
                        }
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E6DFD1]"
                          style={{
                            color:
                              paymentMethod === 'UPI'
                                ? basketStore.accentHex
                                : '#646962',
                          }}
                        >
                          <QrCode className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#1F241F]">
                              {lang === 'kn'
                                ? 'UPI QR ಕೋಡ್ ಪಾವತಿ'
                                : 'UPI QR Code Payment'}
                            </p>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                paymentMethod === 'UPI'
                                  ? 'border-transparent text-white'
                                  : 'border-[#C9C2B4] bg-white'
                              }`}
                              style={
                                paymentMethod === 'UPI'
                                  ? { backgroundColor: basketStore.accentHex }
                                  : undefined
                              }
                            >
                              {paymentMethod === 'UPI' && (
                                <Check className="h-2.5 w-2.5" />
                              )}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#5F645E]">
                            {lang === 'kn'
                              ? 'GPay, PhonePe, Paytm, BHIM ಮತ್ತು ಇತರೆ UPI ಆ್ಯಪ್ ಮೂಲಕ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಪಾವತಿಸಿ'
                              : 'Scan and Pay via GPay, PhonePe, Paytm, BHIM & other UPI apps'}
                          </p>
                        </div>
                      </button>

                      {/* Option 2: Cash on Delivery (COD) */}
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('COD');
                          setFormError(null);
                        }}
                        className="flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer"
                        style={
                          isCodSelected
                            ? {
                                borderColor: basketStore.accentHex,
                                backgroundColor: basketStore.washHex,
                                boxShadow: `0 0 0 1px ${basketStore.accentHex}`,
                              }
                            : {
                                borderColor: '#ECE7DC',
                                backgroundColor: '#FCFBF7',
                              }
                        }
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E6DFD1]"
                          style={{
                            color: isCodSelected
                              ? basketStore.accentHex
                              : '#646962',
                          }}
                        >
                          <Banknote className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#1F241F]">
                              {lang === 'kn'
                                ? 'ನಗದು ಪಾವತಿ (Cash on Delivery)'
                                : 'Cash on Delivery (COD)'}
                            </p>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                isCodSelected
                                  ? 'border-transparent text-white'
                                  : 'border-[#C9C2B4] bg-white'
                              }`}
                              style={
                                isCodSelected
                                  ? { backgroundColor: basketStore.accentHex }
                                  : undefined
                              }
                            >
                              {isCodSelected && (
                                <Check className="h-2.5 w-2.5" />
                              )}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#5F645E]">
                            {lang === 'kn'
                              ? 'ಆರ್ಡರ್ ತಲುಪಿದಾಗ ಅಥವಾ ಅಂಗಡಿಯಲ್ಲಿ ಪಿಕಪ್ ಮಾಡುವಾಗ ನಗದು ಪಾವತಿಸಿ'
                              : 'Pay when your order arrives or at the shop pickup counter'}
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* ── UPI QR Code Panel (Dynamic NPCI QR + UTR + Optional Proof) ── */}
                    {paymentMethod === 'UPI' && (
                      <div className="space-y-3 rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] p-3.5">
                        {/* Supported UPI Apps Strip */}
                        <div>
                          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#1F241F]">
                            <Smartphone className="h-3.5 w-3.5 text-[#236B48]" />
                            <span>
                              {lang === 'kn'
                                ? 'ನೀವು ಬಳಸುವ UPI ಆ್ಯಪ್ ಆಯ್ಕೆಮಾಡಿ'
                                : 'Choose your UPI App'}
                            </span>
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {UPI_APP_OPTIONS.map((opt) => {
                              const selected = upiChannel === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setUpiChannel(opt.id)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-2 py-1 text-[11px] font-semibold transition-all cursor-pointer"
                                  style={
                                    selected
                                      ? {
                                          borderColor: basketStore.accentHex,
                                          boxShadow: `0 0 0 1px ${basketStore.accentHex}`,
                                          color: '#1F241F',
                                        }
                                      : {
                                          borderColor: '#E5DFD3',
                                          color: '#585D57',
                                        }
                                  }
                                >
                                  <span
                                    className="flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold"
                                    style={{
                                      backgroundColor: opt.badgeBg,
                                      color: opt.badgeFg,
                                    }}
                                  >
                                    {opt.badgeText}
                                  </span>
                                  <span>
                                    {lang === 'kn' ? opt.labelKn : opt.labelEn}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {hasMerchantUpi && upiPaymentUri ? (
                          <>
                            {deviceInfo.isMobile ? (
                              /* Mobile Flow: Direct UPI App Intent / Deep Link Launcher */
                              <div className="rounded-xl border border-[#E6DFD1] bg-white p-3.5 text-center">
                                <div className="mb-3 flex items-center justify-between gap-2 text-left">
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-[#1F241F]">
                                      {merchantDisplayName}
                                    </p>
                                    <p className="text-[10.5px] text-[#666B64] tabular-nums">
                                      {lang === 'kn'
                                        ? 'ಆರ್ಡರ್ ಉಲ್ಲೇಖ:'
                                        : 'Order Ref:'}{' '}
                                      <span className="font-mono font-semibold text-[#1F241F]">
                                        {draftOrderRef}
                                      </span>
                                    </p>
                                  </div>
                                  <span className="rounded-lg bg-[#EAF5EE] px-2.5 py-1 text-xs font-bold text-[#1E5C3E] tabular-nums shrink-0">
                                    ₹{formatExactInr(summary.grandTotal)}
                                  </span>
                                </div>

                                <a
                                  href={selectedAppDeepLink || upiPaymentUri}
                                  onClick={() => {
                                    setFormError(null);
                                    setUpiLaunchNotice(
                                      lang === 'kn'
                                        ? `₹${formatExactInr(summary.grandTotal)} ಪಾವತಿಸಲು ${upiChannel} ತೆರೆಯಲಾಗುತ್ತಿದೆ. ಪಾವತಿ ಪೂರ್ಣಗೊಂಡ ನಂತರ ಕೆಳಗೆ UTR ನಮೂದಿಸಿ.`
                                        : `Opening ${upiChannel} for ₹${formatExactInr(summary.grandTotal)} (Ref: ${draftOrderRef}). After paying, enter your UTR below.`
                                    );
                                  }}
                                  data-testid="mobile-pay-with-upi-link"
                                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold text-white shadow-xs transition-opacity hover:opacity-95"
                                  style={{
                                    backgroundColor: basketStore.accentHex,
                                  }}
                                >
                                  <Smartphone className="h-4 w-4" />
                                  <span>
                                    {upiChannel === 'Other UPI Apps'
                                      ? lang === 'kn'
                                        ? `UPI ಮೂಲಕ ಪಾವತಿಸಿ • ₹${formatExactInr(summary.grandTotal)}`
                                        : `Pay with UPI • ₹${formatExactInr(summary.grandTotal)}`
                                      : lang === 'kn'
                                        ? `${upiChannel} / UPI ಮೂಲಕ ಪಾವತಿಸಿ • ₹${formatExactInr(summary.grandTotal)}`
                                        : `Pay with UPI (${upiChannel}) • ₹${formatExactInr(summary.grandTotal)}`}
                                  </span>
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>

                                {upiChannel !== 'Other UPI Apps' && (
                                  <a
                                    href={upiPaymentUri}
                                    onClick={() => {
                                      setUpiChannel('Other UPI Apps');
                                      setFormError(null);
                                      setUpiLaunchNotice(
                                        lang === 'kn'
                                          ? `₹${formatExactInr(summary.grandTotal)} ಪಾವತಿಸಲು ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿರುವ UPI ಆ್ಯಪ್ ಪಟ್ಟಿ ತೆರೆಯಲಾಗುತ್ತಿದೆ.`
                                          : `Opening installed UPI app chooser for ₹${formatExactInr(summary.grandTotal)} (Ref: ${draftOrderRef}).`
                                      );
                                    }}
                                    data-testid="mobile-upi-chooser-link"
                                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#CEE6D7] bg-[#F2FAF5] px-3 py-2 text-[11px] font-semibold text-[#1E5C3E] hover:bg-[#E4F4EA]"
                                  >
                                    <span>
                                      {lang === 'kn'
                                        ? 'ಇತರೆ UPI ಆ್ಯಪ್ ಆಯ್ಕೆಮಾಡಿ (Pay with UPI)'
                                        : 'Pay with any installed UPI app (Choose App)'}
                                    </span>
                                  </a>
                                )}

                                {upiLaunchNotice && (
                                  <p
                                    role="status"
                                    className="mt-2.5 rounded-lg border border-[#CEE6D7] bg-[#F4FAF6] px-2.5 py-2 text-left text-[11px] leading-snug text-[#1E5C3E]"
                                  >
                                    {upiLaunchNotice}
                                  </p>
                                )}

                                {/* Merchant UPI ID + One-Click Copy */}
                                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FCFBF7] px-2.5 py-1.5 text-left">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-medium uppercase tracking-wide text-[#757A73]">
                                      {lang === 'kn'
                                        ? 'ಅಂಗಡಿ UPI ID'
                                        : 'Merchant UPI ID'}
                                    </p>
                                    <p className="truncate font-mono text-xs font-semibold text-[#1F241F]">
                                      {merchantUpiId}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleCopyMerchantUpi}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E2DCCE] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#1F241F] hover:bg-[#F8F5EE] cursor-pointer"
                                  >
                                    {copiedMerchantUpi ? (
                                      <>
                                        <Check className="h-3 w-3 text-[#236B48]" />
                                        <span className="text-[#236B48]">
                                          {lang === 'kn'
                                            ? 'ನಕಲಿಸಲಾಗಿದೆ'
                                            : 'Copied'}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        <span>
                                          {lang === 'kn'
                                            ? 'ನಕಲಿಸಿ'
                                            : 'Copy UPI ID'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                {/* Optional QR toggle on mobile (for scanning from another phone) */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowQrOnMobile((prev) => !prev)
                                  }
                                  className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#535852] underline hover:text-[#1F241F] cursor-pointer"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                  <span>
                                    {showQrOnMobile
                                      ? lang === 'kn'
                                        ? 'QR ಕೋಡ್ ಮರೆಮಾಡಿ'
                                        : 'Hide QR Code'
                                      : lang === 'kn'
                                        ? 'ಬೇರೆ ಫೋನ್‌ನಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಲು QR ತೋರಿಸಿ'
                                        : 'Show QR Code to scan from another phone'}
                                  </span>
                                </button>

                                {showQrOnMobile && (
                                  <div className="mx-auto mt-2.5 flex h-44 w-44 items-center justify-center rounded-xl border border-[#EFEAE0] bg-white p-2">
                                    {qrLoading || !qrDataUrl ? (
                                      <Loader2 className="h-6 w-6 animate-spin text-[#236B48]" />
                                    ) : (
                                      <img
                                        src={qrDataUrl}
                                        alt={`Dynamic UPI QR code for ${merchantDisplayName} ₹${formatExactInr(summary.grandTotal)}`}
                                        className="h-full w-full object-contain"
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              /* Desktop Flow: Scannable Dynamic QR Code */
                              <div
                                data-testid="desktop-upi-qr-card"
                                className="rounded-xl border border-[#E6DFD1] bg-white p-3.5 text-center"
                              >
                                <div className="mb-2 flex items-center justify-between gap-2 text-left">
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-[#1F241F]">
                                      {merchantDisplayName}
                                    </p>
                                    <p className="text-[10.5px] text-[#666B64] tabular-nums">
                                      {lang === 'kn'
                                        ? 'ಆರ್ಡರ್ ಉಲ್ಲೇಖ:'
                                        : 'Order Ref:'}{' '}
                                      <span className="font-mono font-semibold text-[#1F241F]">
                                        {draftOrderRef}
                                      </span>
                                    </p>
                                  </div>
                                  <span className="rounded-lg bg-[#EAF5EE] px-2.5 py-1 text-xs font-bold text-[#1E5C3E] tabular-nums shrink-0">
                                    ₹{formatExactInr(summary.grandTotal)}
                                  </span>
                                </div>

                                <div className="mx-auto my-2 flex h-48 w-48 items-center justify-center rounded-xl border border-[#EFEAE0] bg-white p-2">
                                  {qrLoading || !qrDataUrl ? (
                                    <Loader2 className="h-6 w-6 animate-spin text-[#236B48]" />
                                  ) : (
                                    <img
                                      src={qrDataUrl}
                                      alt={`Dynamic UPI QR code for ${merchantDisplayName} ₹${formatExactInr(summary.grandTotal)}`}
                                      className="h-full w-full object-contain"
                                    />
                                  )}
                                </div>

                                <p className="mb-2 text-[11px] leading-snug text-[#585D57] tabular-nums">
                                  {lang === 'kn'
                                    ? `${upiChannel} ಅಥವಾ ಯಾವುದೇ UPI ಆ್ಯಪ್ ಮೂಲಕ ಈ ಡೈನಾಮಿಕ್ QR ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ (₹${formatExactInr(summary.grandTotal)} ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಭರ್ತಿಯಾಗುತ್ತದೆ).`
                                    : `Scan with ${upiChannel} or any UPI app on your phone — exact bill ₹${formatExactInr(summary.grandTotal)} is pre-filled.`}
                                </p>

                                {/* Merchant UPI ID + One-Click Copy */}
                                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#ECE7DC] bg-[#FCFBF7] px-2.5 py-1.5 text-left">
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-medium uppercase tracking-wide text-[#757A73]">
                                      {lang === 'kn'
                                        ? 'ಅಂಗಡಿ UPI ID'
                                        : 'Merchant UPI ID'}
                                    </p>
                                    <p className="truncate font-mono text-xs font-semibold text-[#1F241F]">
                                      {merchantUpiId}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleCopyMerchantUpi}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E2DCCE] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#1F241F] hover:bg-[#F8F5EE] cursor-pointer"
                                  >
                                    {copiedMerchantUpi ? (
                                      <>
                                        <Check className="h-3 w-3 text-[#236B48]" />
                                        <span className="text-[#236B48]">
                                          {lang === 'kn'
                                            ? 'ನಕಲಿಸಲಾಗಿದೆ'
                                            : 'Copied'}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        <span>
                                          {lang === 'kn'
                                            ? 'ನಕಲಿಸಿ'
                                            : 'Copy UPI ID'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Step 2: Payment Confirmation (UTR + Optional Screenshot) */}
                            <div className="space-y-2.5 rounded-xl border border-[#E6DFD1] bg-white p-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1F241F]">
                                <ShieldCheck className="h-3.5 w-3.5 text-[#236B48]" />
                                <span>
                                  {lang === 'kn'
                                    ? 'ಪಾವತಿ ದೃಢೀಕರಣ ವಿವರ ನಮೂದಿಸಿ'
                                    : 'Confirm Your UPI Payment'}
                                </span>
                              </div>

                              <div>
                                <label
                                  htmlFor="kirana-utr-input"
                                  className="mb-1 block text-[11px] font-semibold text-[#4B504A]"
                                >
                                  {lang === 'kn'
                                    ? 'UPI ವಹಿವಾಟು ಸಂಖ್ಯೆ (UTR / Ref No.) *'
                                    : 'UPI Transaction Reference Number (UTR) *'}
                                </label>
                                <input
                                  id="kirana-utr-input"
                                  type="text"
                                  value={utrInput}
                                  onChange={(e) => {
                                    setUtrInput(e.target.value);
                                    setFormError(null);
                                  }}
                                  placeholder={
                                    lang === 'kn'
                                      ? 'ಉದಾ: 412345678901 (12 ಅಂಕಿಗಳ UTR)'
                                      : 'e.g. 412345678901 (12-digit UTR from UPI app)'
                                  }
                                  maxLength={40}
                                  className="w-full rounded-lg border border-[#E2DCCE] bg-[#FCFBF7] px-3 py-2 font-mono text-xs text-[#1F241F] focus:border-[#236B48] focus:bg-white focus:outline-none"
                                />
                                {utrInput.trim().length > 0 && (
                                  <p className="mt-1 text-[10.5px] text-[#666B64]">
                                    {isValidUtrNumber(utrInput) ? (
                                      <span className="font-medium text-[#236B48]">
                                        ✓{' '}
                                        {lang === 'kn'
                                          ? `ಮಾನ್ಯ UTR: ${normalizedUtrPreview}`
                                          : `Valid UTR format: ${normalizedUtrPreview}`}
                                      </span>
                                    ) : (
                                      <span className="text-[#B84A27]">
                                        {lang === 'kn'
                                          ? 'ಕನಿಷ್ಠ 8 ಅಕ್ಷರ/ಅಂಕಿಗಳ UTR ನಮೂದಿಸಿ'
                                          : 'Enter at least 8 letters/digits from your UPI receipt'}
                                      </span>
                                    )}
                                  </p>
                                )}
                              </div>

                              {/* Optional Payment Screenshot Upload */}
                              <div>
                                <label className="mb-1 block text-[11px] font-semibold text-[#4B504A]">
                                  {lang === 'kn'
                                    ? 'ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ (ಐಚ್ಛಿಕ)'
                                    : 'Upload Payment Screenshot (Optional)'}
                                </label>
                                <input
                                  ref={fileInputRef}
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  onChange={handleSelectScreenshot}
                                  className="hidden"
                                />
                                {screenshotPreviewUrl && screenshotFile ? (
                                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CEE6D7] bg-[#F4FAF6] p-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <img
                                        src={screenshotPreviewUrl}
                                        alt="Payment proof preview"
                                        className="h-10 w-10 shrink-0 rounded-md border border-[#DCE6DF] object-cover bg-white"
                                      />
                                      <div className="min-w-0">
                                        <p className="truncate text-[11px] font-semibold text-[#1F241F]">
                                          {screenshotFile.name}
                                        </p>
                                        <p className="text-[10px] text-[#585D57] tabular-nums">
                                          {(
                                            screenshotFile.size / 1024
                                          ).toFixed(0)}{' '}
                                          KB
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={clearScreenshot}
                                      className="rounded-md border border-[#E5DFD3] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#B84A27] hover:bg-[#FDF0EB] cursor-pointer"
                                    >
                                      {lang === 'kn' ? 'ತೆಗೆದುಹಾಕಿ' : 'Remove'}
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D3CCB9] bg-[#FCFBF7] px-3 py-2 text-[11px] font-semibold text-[#535852] hover:border-[#236B48] hover:text-[#236B48] cursor-pointer"
                                  >
                                    <ImagePlus className="h-3.5 w-3.5" />
                                    <span>
                                      {lang === 'kn'
                                        ? 'ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಆಯ್ಕೆಮಾಡಿ (JPG / PNG / WEBP)'
                                        : 'Attach Payment Screenshot (JPG / PNG / WEBP)'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              <p className="rounded-lg bg-[#FEF7E8] px-2.5 py-2 text-[10.5px] leading-snug text-[#7E520B]">
                                {lang === 'kn'
                                  ? 'ಸೂಚನೆ: ಅಂಗಡಿ ಮಾಲೀಕರು ನಿಮ್ಮ UTR ಪಾವತಿಯನ್ನು ಪರಿಶೀಲಿಸುವವರೆಗೆ ಆರ್ಡರ್ "Awaiting Verification" ಸ್ಥಿತಿಯಲ್ಲಿರುತ್ತದೆ.'
                                  : 'Note: Your order will be saved as Awaiting Verification until the shop owner confirms receipt of your UPI payment.'}
                              </p>
                            </div>
                          </>
                        ) : (
                          /* Honest Unconfigured Merchant UPI Notice (Never invents a fake UPI ID) */
                          <div className="rounded-xl border border-[#EED9B7] bg-[#FEF7E8] p-3 text-[11px] leading-relaxed text-[#7E520B]">
                            <p className="font-semibold text-[#664106]">
                              {lang === 'kn'
                                ? 'ಈ ಅಂಗಡಿಗೆ UPI QR ಇನ್ನೂ ಸಕ್ರಿಯಗೊಂಡಿಲ್ಲ'
                                : 'Merchant UPI QR Not Configured Yet'}
                            </p>
                            <p className="mt-1">
                              {lang === 'kn'
                                ? `${basketStore.nameKn} ಮಾಲೀಕರು Shop Owner Portal → UPI Payments ನಲ್ಲಿ ತಮ್ಮ ಅಂಗಡಿ UPI ID ಸೇರಿಸಬೇಕಿದೆ. ಈಗಲೇ ಆರ್ಡರ್ ಮಾಡಲು Cash on Delivery (COD) ಆಯ್ಕೆಮಾಡಿ.`
                                : `${basketStore.nameEn} has not configured a Merchant UPI ID yet (Shop Owner Portal → UPI Payments). Please switch to Cash on Delivery (COD) below to confirm your order right now.`}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentMethod('COD');
                                setFormError(null);
                              }}
                              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-95 cursor-pointer"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              <span>
                                {lang === 'kn'
                                  ? 'Cash on Delivery ಆಯ್ಕೆಮಾಡಿ'
                                  : 'Switch to Cash on Delivery'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* COD Helpful Confirmation Note */}
                    {isCodSelected && (
                      <div className="rounded-xl border border-[#CEE6D7] bg-[#F4FAF6] px-3 py-2.5 text-[11px] leading-snug text-[#1E5C3E]">
                        {lang === 'kn'
                          ? 'ನಗದು ಆರ್ಡರ್ ತಕ್ಷಣವೇ ದೃಢಪಡುತ್ತದೆ. ಆರ್ಡರ್ ತಲುಪಿದಾಗ ಅಥವಾ ಅಂಗಡಿ ಕೌಂಟರ್‌ನಲ್ಲಿ ನಗದು ಪಾವತಿಸಿ.'
                          : 'Your COD order confirms immediately without online payment. Pay cash at delivery or shop pickup counter.'}
                      </div>
                    )}

                    {/* Customer Contact Inputs */}
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#666B64]">
                        {lang === 'kn' ? 'ಸಂಪರ್ಕ ವಿವರ' : 'Contact Details'}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          maxLength={100}
                          placeholder={lang === 'kn' ? 'ನಿಮ್ಮ ಹೆಸರು' : 'Your name'}
                          className="rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                        />
                        <input
                          type="tel"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          maxLength={24}
                          placeholder={
                            lang === 'kn' ? 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ' : 'Mobile number'
                          }
                          className="rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none tabular-nums"
                        />
                      </div>

                      {effectiveFulfilmentMode !== 'self-pickup' && (
                        <input
                          type="text"
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          maxLength={240}
                          placeholder={
                            lang === 'kn'
                              ? 'ಮನೆ ವಿಳಾಸ'
                              : 'Neighborhood delivery address'
                          }
                          className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
                        />
                      )}
                    </div>

                    {formError && (
                      <p className="rounded-lg border border-[#F2D4C8] bg-[#FDF0EB] px-3 py-2 text-xs font-medium text-[#B84A27]">
                        {formError}
                      </p>
                    )}
                  </form>
                </div>
              )}
            </div>

            {/* Sticky Drawer Checkout Footer */}
            {summary.totalCount > 0 && !lastOrder && (
              <div className="border-t border-[#ECE7DC] bg-white px-5 py-4">
                <div className="mb-3 space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between text-[#5F645E]">
                    <span>{lang === 'kn' ? 'ಉಪ-ಒಟ್ಟು' : 'Items Subtotal'}</span>
                    <span>₹{formatExactInr(summary.subtotal)}</span>
                  </div>
                  {summary.discount > 0 && (
                    <div className="flex justify-between font-semibold text-[#236B48]">
                      <span>
                        {lang === 'kn' ? 'ಅಂಗಡಿ ರಿಯಾಯಿತಿ' : 'Basket Discount'}
                      </span>
                      <span>− ₹{formatExactInr(summary.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#5F645E]">
                    <span>
                      {lang === 'kn' ? 'ವಿತರಣಾ ಶುಲ್ಕ' : 'Fulfilment Fee'}
                    </span>
                    <span>
                      {summary.deliveryFee === 0
                        ? lang === 'kn'
                          ? 'ಉಚಿತ'
                          : 'Free'
                        : `₹${formatExactInr(summary.deliveryFee)}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5F645E]">
                    <span>
                      {lang === 'kn' ? 'ತೆರಿಗೆ (GST ಒಳಗೊಂಡಿದೆ)' : 'Taxes (GST incl.)'}
                    </span>
                    <span>₹{formatExactInr(summary.taxAmount)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#F0EBE1] pt-2 text-sm font-bold text-[#1F241F]">
                    <span>
                      {lang === 'kn' ? 'ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ' : 'Total Payable'}
                    </span>
                    <span>₹{formatExactInr(summary.grandTotal)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  form="kirana-checkout-form"
                  disabled={
                    submitting || (paymentMethod === 'UPI' && !hasMerchantUpi)
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                  style={{ backgroundColor: basketStore.accentHex }}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {submitting
                      ? submittingPhase === 'uploading'
                        ? lang === 'kn'
                          ? 'ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಅಪ್‌ಲೋಡ್ ಆಗುತ್ತಿದೆ...'
                          : 'Uploading Payment Screenshot...'
                        : paymentMethod === 'UPI'
                          ? lang === 'kn'
                            ? 'UPI ಪಾವತಿ ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ...'
                            : 'Submitting UPI Payment...'
                          : lang === 'kn'
                            ? 'COD ಆರ್ಡರ್ ದೃಢೀಕರಿಸಲಾಗುತ್ತಿದೆ...'
                            : 'Confirming COD Order...'
                      : paymentMethod === 'UPI'
                        ? lang === 'kn'
                          ? `UPI ಪಾವತಿ ಸಲ್ಲಿಸಿ • ₹${formatExactInr(summary.grandTotal)}`
                          : `Submit UPI Payment • ₹${formatExactInr(summary.grandTotal)}`
                        : lang === 'kn'
                          ? `COD ಆರ್ಡರ್ ದೃಢೀಕರಿಸಿ • ₹${formatExactInr(summary.grandTotal)}`
                          : `Place COD Order • ₹${formatExactInr(summary.grandTotal)}`}
                  </span>
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  ClipboardList,
  Flame,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { Product, ProductCategory, PRODUCTS } from '../data/products';
import { STORE_MAP, StoreId } from '../data/stores';
import {
  KiranaOrder,
  Language,
  OrderStatus,
  PaymentStatus,
  SellingUnit,
  ShopInventoryRecord,
  ShopOwnershipDoc,
  ShopProductCostRecord,
  ShopStatusMode,
  UserAccount,
} from '../types';
import { evaluateLiveShopStatus } from '../utils/shopHours';
import {
  computeOwnerDashboardStats,
  computeProductDemandAnalytics,
  computeSalesPerformanceSeries,
  computeSalesPeriodSummary,
  computeSmartRestockSummary,
  computeStockAlerts,
  DemandPeriod,
} from '../utils/shopAnalytics';
import {
  formatBaseQty,
  getBaseUnitForSellingUnit,
  resolveUnitConfig,
} from '../utils/unitMath';
import {
  AvailableRegistrationShop,
  buildShopCatalog,
  claimShopOwnership,
  deleteShopProduct,
  ExtractedPdfCatalogProduct,
  fetchAvailableRegistrationShops,
  importPdfCatalogItemsToShop,
  markCodOrderCashCollected,
  PdfImportSummary,
  receiveStockArrival,
  rejectShopUpiPayment,
  restoreDeletedShopProduct,
  updateShopDeliveryRadius,
  updateShopMerchantUpiConfig,
  updateShopOrderStatus,
  updateShopTimingsAndStatus,
  upsertShopCostPrice,
  upsertShopInventoryItem,
  verifyShopUpiPayment,
} from '../services/kiranaDb';
import {
  OwnerDashboardTab,
  OwnerPortalSection,
} from './owner/OwnerDashboardTab';
import { OwnerInventoryTab } from './owner/OwnerInventoryTab';
import { OwnerOrdersTab } from './owner/OwnerOrdersTab';
import { OwnerPaymentsTab } from './owner/OwnerPaymentsTab';
import { OwnerDemandTab } from './owner/OwnerDemandTab';
import { OwnerRestockTab } from './owner/OwnerRestockTab';
import { OwnerSalesReportsTab } from './owner/OwnerSalesReportsTab';

interface ShopOwnerPortalProps {
  isOpen: boolean;
  fullPageMode?: boolean;
  onClose: () => void;
  lang: Language;
  user: User | null;
  ownerAccount: UserAccount;
  onSignOut: () => Promise<void>;
  ownedShopDoc: ShopOwnershipDoc | null;
  ownedShopId: StoreId | null;
  onShopClaimed?: (shopId: StoreId) => void;
  urlAccessForbidden?: { requestedShopRaw: string } | null;
  onReturnToOwnShop?: () => void;
  shopInventory: Record<string, ShopInventoryRecord>;
  shopCosts: Record<string, ShopProductCostRecord>;
  shopOrders: KiranaOrder[];
  onNotify: (msg: string) => void;
}

export const ShopOwnerPortal: React.FC<ShopOwnerPortalProps> = ({
  isOpen,
  fullPageMode = false,
  onClose,
  lang,
  user,
  ownerAccount,
  onSignOut,
  ownedShopDoc,
  ownedShopId,
  onShopClaimed,
  urlAccessForbidden,
  onReturnToOwnShop,
  shopInventory,
  shopCosts,
  shopOrders,
  onNotify,
}) => {
  const [activeSection, setActiveSection] =
    useState<OwnerPortalSection>('dashboard');
  const [claimingShopId, setClaimingShopId] = useState<StoreId | null>(null);
  const [availableSlots, setAvailableSlots] = useState<
    AvailableRegistrationShop[]
  >([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);

  // Low-stock notification popover
  const [showNotifications, setShowNotifications] = useState(false);

  // Demand analytics period
  const [demandPeriod, setDemandPeriod] = useState<DemandPeriod>('30d');

  // Action locks
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [restockingId, setRestockingId] = useState<string | null>(null);
  const [savingRadius, setSavingRadius] = useState(false);
  const [savingMerchantUpi, setSavingMerchantUpi] = useState(false);
  const [savingShopTimings, setSavingShopTimings] = useState(false);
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

  const ownedStore = ownedShopId ? STORE_MAP[ownedShopId] : null;
  const ownedDeliveryRadiusKm = ownedShopId
    ? (ownedShopDoc?.deliveryRadiusKm ??
        STORE_MAP[ownedShopId].defaultDeliveryRadiusKm)
    : 3;

  const liveShopStatus = useMemo(() => {
    if (!ownedStore) return null;
    return evaluateLiveShopStatus(ownedStore, ownedShopDoc, liveNow);
  }, [ownedStore, ownedShopDoc, liveNow]);

  // Load ONLY unclaimed registration slots when a legacy owner account has no assigned shop yet
  useEffect(() => {
    if (!user || ownedShopId) {
      setAvailableSlots([]);
      return;
    }
    let active = true;
    setLoadingSlots(true);
    fetchAvailableRegistrationShops()
      .then((slots) => {
        if (active) setAvailableSlots(slots);
      })
      .catch(() => {
        if (active) setAvailableSlots([]);
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [user, ownedShopId]);

  const awaitingUpiCount = useMemo(
    () =>
      shopOrders.filter(
        (o) =>
          o.paymentMethod === 'UPI' &&
          (o.paymentStatus === 'Awaiting Verification' ||
            o.status === 'Awaiting Payment Verification')
      ).length,
    [shopOrders]
  );

  // Isolated catalog for this shop only
  const shopCatalog: Product[] = useMemo(() => {
    if (!ownedShopId) return PRODUCTS;
    return buildShopCatalog(ownedShopId, shopInventory);
  }, [ownedShopId, shopInventory]);

  const catalogMap = useMemo(() => {
    const map: Record<string, Product> = {};
    for (const p of shopCatalog) map[p.id] = p;
    return map;
  }, [shopCatalog]);

  // Real-data Dashboard KPIs
  const dashboardStats = useMemo(() => {
    if (!ownedShopId) {
      return {
        totalOrders: 0,
        pendingOrders: 0,
        acceptedOrders: 0,
        processingOrders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
        totalRevenue: 0,
        pendingPipelineRevenue: 0,
        totalProducts: 0,
        inStockProducts: 0,
        lowStockProducts: 0,
        outOfStockProducts: 0,
        lowAndOutStockCount: 0,
        estimatedCompletedProfit: 0,
      };
    }
    return computeOwnerDashboardStats(
      shopOrders,
      shopCatalog,
      shopInventory,
      ownedShopId,
      shopCosts
    );
  }, [shopOrders, shopCatalog, shopInventory, ownedShopId, shopCosts]);

  // Stock alerts (Out of stock, Low stock, Approaching expiry)
  const stockAlerts = useMemo(() => {
    if (!ownedShopId) {
      return { outOfStock: [], lowStock: [], approachingExpiry: [] };
    }
    return computeStockAlerts(shopCatalog, shopInventory, ownedShopId);
  }, [shopCatalog, shopInventory, ownedShopId]);

  // Completed-order Demand Analytics for the active period AND 30d baseline for Smart Restock
  const demandAnalytics = useMemo(() => {
    if (!ownedShopId) {
      return {
        period: demandPeriod,
        completedOrdersInPeriod: 0,
        totalRevenueInPeriod: 0,
        totalItemsSoldInPeriod: 0,
        entries: [],
        topSelling: [],
        highDemandCount: 0,
        mediumDemandCount: 0,
        lowDemandCount: 0,
        restockCandidates: [],
      };
    }
    return computeProductDemandAnalytics(
      shopOrders,
      shopCatalog,
      shopInventory,
      ownedShopId,
      demandPeriod
    );
  }, [shopOrders, shopCatalog, shopInventory, ownedShopId, demandPeriod]);

  const demand30d = useMemo(() => {
    if (!ownedShopId) return demandAnalytics;
    if (demandPeriod === '30d') return demandAnalytics;
    return computeProductDemandAnalytics(
      shopOrders,
      shopCatalog,
      shopInventory,
      ownedShopId,
      '30d'
    );
  }, [shopOrders, shopCatalog, shopInventory, ownedShopId, demandPeriod, demandAnalytics]);

  const smartRestock = useMemo(
    () => computeSmartRestockSummary(demand30d),
    [demand30d]
  );

  const periodSummaries = useMemo(
    () => [
      computeSalesPeriodSummary(shopOrders, shopCosts, 'today'),
      computeSalesPeriodSummary(shopOrders, shopCosts, '7d'),
      computeSalesPeriodSummary(shopOrders, shopCosts, '30d'),
    ],
    [shopOrders, shopCosts]
  );

  const daily7Series = useMemo(
    () => computeSalesPerformanceSeries(shopOrders, shopCosts, 'daily'),
    [shopOrders, shopCosts]
  );

  const totalStockAlertsCount =
    stockAlerts.outOfStock.length +
    stockAlerts.lowStock.length +
    stockAlerts.approachingExpiry.length;

  if (!isOpen && !fullPageMode) return null;

  // ── Action Handlers ──

  const handleSaveInventoryRow = async (
    product: Product,
    payload: {
      sellingUnit: SellingUnit;
      priceUnitBaseQty: number;
      minOrderBaseQty: number;
      stepBaseQty: number;
      stockBaseQty: number;
      minAlertBaseQty: number;
      price: number;
      costPrice: number | null;
      expiryDate?: string;
      available: boolean;
      nameEn?: string;
      nameKn?: string;
      nameHi?: string;
      brandName?: string;
      subcategory?: string;
      packageSize?: string;
      needsReview?: boolean;
      category?: ProductCategory;
      image?: string;
    }
  ) => {
    if (!ownedShopId) return;
    setPortalError(null);
    try {
      const baseUnit = getBaseUnitForSellingUnit(payload.sellingUnit);
      await upsertShopInventoryItem(ownedShopId, {
        productId: product.id,
        stockBaseQty: payload.stockBaseQty,
        price: payload.price,
        priceUnavailable: payload.price <= 0,
        available: payload.stockBaseQty > 0,
        minAlertBaseQty: payload.minAlertBaseQty,
        sellingUnit: payload.sellingUnit,
        priceUnitBaseQty: payload.priceUnitBaseQty,
        minOrderBaseQty: payload.minOrderBaseQty,
        stepBaseQty: payload.stepBaseQty,
        expiryDate: payload.expiryDate,
        isCustom: product.isCustom,
        deleted: false,
        nameEn: payload.nameEn ?? (product.isCustom ? product.nameEn : undefined),
        nameKn: payload.nameKn ?? (product.isCustom ? product.nameKn : undefined),
        nameHi: payload.nameHi ?? (product.isCustom ? product.nameHi : undefined),
        brandName:
          payload.brandName !== undefined
            ? payload.brandName
            : product.isCustom
              ? product.brandName
              : undefined,
        subcategory:
          payload.subcategory !== undefined
            ? payload.subcategory
            : product.isCustom
              ? product.subcategory
              : undefined,
        packageSize:
          payload.packageSize !== undefined
            ? payload.packageSize
            : product.isCustom
              ? product.packageSize
              : undefined,
        needsReview:
          typeof payload.needsReview === 'boolean'
            ? payload.needsReview
            : product.needsReview,
        category:
          payload.category ?? (product.isCustom ? product.category : undefined),
        unitEn: product.isCustom
          ? formatBaseQty(
              payload.priceUnitBaseQty,
              { baseUnit, sellingUnit: payload.sellingUnit },
              'en'
            )
          : undefined,
        unitKn: product.isCustom
          ? formatBaseQty(
              payload.priceUnitBaseQty,
              { baseUnit, sellingUnit: payload.sellingUnit },
              'kn'
            )
          : undefined,
        image: payload.image ?? (product.isCustom ? product.image : undefined),
        imageFormat: product.imageFormat,
        sourcePdfHash: product.sourcePdfHash,
        createdAtMs: product.createdAtMs,
        baseIdentity: product.isCustom ? product.baseIdentity : undefined,
      });

      if (payload.costPrice !== null && !Number.isNaN(payload.costPrice)) {
        await upsertShopCostPrice(ownedShopId, product.id, payload.costPrice);
      }

      onNotify(
        `Saved ${payload.nameEn ?? product.nameEn} for ${ownedStore?.nameEn}`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Failed to save inventory update.'
      );
    }
  };

  const handleImportPdfCatalog = async (
    items: ExtractedPdfCatalogProduct[]
  ): Promise<PdfImportSummary> => {
    if (!ownedShopId) {
      throw new Error('Select and register a shop first.');
    }
    setPortalError(null);
    const summary = await importPdfCatalogItemsToShop(
      ownedShopId,
      items,
      shopInventory,
      shopCatalog
    );
    onNotify(
      `Imported ${summary.addedCount} product${summary.addedCount === 1 ? '' : 's'} into ${ownedStore?.nameEn}${
        summary.skippedDuplicateCount > 0
          ? ` (${summary.skippedDuplicateCount} duplicate${summary.skippedDuplicateCount === 1 ? '' : 's'} skipped)`
          : ''
      }`
    );
    return summary;
  };

  const handleAddNewProduct = async (payload: {
    nameEn: string;
    nameKn: string;
    nameHi: string;
    category: ProductCategory;
    sellingUnit: SellingUnit;
    priceUnitBaseQty: number;
    minOrderBaseQty: number;
    stepBaseQty: number;
    stockBaseQty: number;
    minAlertBaseQty: number;
    price: number;
    costPrice: number | null;
    expiryDate?: string;
    image: string;
  }) => {
    if (!ownedShopId) return;
    setPortalError(null);
    try {
      const baseUnit = getBaseUnitForSellingUnit(payload.sellingUnit);
      const slug = payload.nameEn
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);
      const productId = `custom-${slug || 'item'}-${Date.now().toString(36)}`;

      await upsertShopInventoryItem(ownedShopId, {
        productId,
        stockBaseQty: payload.stockBaseQty,
        price: payload.price,
        available: payload.stockBaseQty > 0,
        minAlertBaseQty: payload.minAlertBaseQty,
        sellingUnit: payload.sellingUnit,
        priceUnitBaseQty: payload.priceUnitBaseQty,
        minOrderBaseQty: payload.minOrderBaseQty,
        stepBaseQty: payload.stepBaseQty,
        expiryDate: payload.expiryDate,
        isCustom: true,
        deleted: false,
        nameEn: payload.nameEn,
        nameKn: payload.nameKn,
        nameHi: payload.nameHi,
        category: payload.category,
        unitEn: formatBaseQty(
          payload.priceUnitBaseQty,
          { baseUnit, sellingUnit: payload.sellingUnit },
          'en'
        ),
        unitKn: formatBaseQty(
          payload.priceUnitBaseQty,
          { baseUnit, sellingUnit: payload.sellingUnit },
          'kn'
        ),
        image: payload.image,
        baseIdentity: slug || productId,
      });

      if (payload.costPrice !== null && !Number.isNaN(payload.costPrice)) {
        await upsertShopCostPrice(ownedShopId, productId, payload.costPrice);
      }

      onNotify(`Added "${payload.nameEn}" to ${ownedStore?.nameEn}`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not add product.'
      );
    }
  };

  const handleReceiveStock = async (product: Product, addBaseQty: number) => {
    if (!ownedShopId) return;
    setPortalError(null);
    try {
      const existingInv = shopInventory[product.id];
      const nextStock = await receiveStockArrival(
        ownedShopId,
        product,
        addBaseQty,
        existingInv
      );
      const cfg = resolveUnitConfig(product, existingInv);
      onNotify(
        `Added +${formatBaseQty(addBaseQty, cfg)} to ${product.nameEn} (Now ${formatBaseQty(nextStock, cfg)})`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not update stock arrival.'
      );
    }
  };

  const handleQuickRestock = async (productId: string, addBaseQty: number) => {
    const product = catalogMap[productId];
    if (!product || !ownedShopId) return;
    setRestockingId(productId);
    try {
      await handleReceiveStock(product, addBaseQty);
    } finally {
      setRestockingId(null);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!ownedShopId) return;
    setPortalError(null);
    try {
      await deleteShopProduct(ownedShopId, product, shopInventory[product.id]);
      onNotify(`Removed "${product.nameEn}" from ${ownedStore?.nameEn}`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not delete product.'
      );
    }
  };

  const handleRestoreDeletedProduct = async (productId: string) => {
    if (!ownedShopId) return;
    setPortalError(null);
    try {
      await restoreDeletedShopProduct(
        ownedShopId,
        productId,
        shopInventory[productId]
      );
      const prod = PRODUCTS.find((p) => p.id === productId);
      onNotify(`Restored "${prod?.nameEn ?? productId}" to inventory`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not restore product.'
      );
    }
  };

  const handleClaimShop = async (shopId: StoreId) => {
    setClaimingShopId(shopId);
    setPortalError(null);
    try {
      await claimShopOwnership(shopId);
      onShopClaimed?.(shopId);
      onNotify(
        `Registered as owner of ${STORE_MAP[shopId].nameEn}. Live inventory synced.`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not claim shop ownership.'
      );
    } finally {
      setClaimingShopId(null);
    }
  };

  const handleAdvanceOrder = async (
    order: KiranaOrder,
    nextStatus: OrderStatus,
    nextPaymentStatus?: PaymentStatus
  ) => {
    setUpdatingOrderId(order.id);
    setPortalError(null);
    try {
      await updateShopOrderStatus(
        order,
        nextStatus,
        nextPaymentStatus ?? order.paymentStatus
      );
      onNotify(`Order ${order.orderNumber} updated to "${nextStatus}"`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not update order status.'
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleSaveDeliveryRadius = async (nextRadiusKm: number) => {
    if (!ownedShopId || !ownedStore) return;
    setSavingRadius(true);
    setPortalError(null);
    try {
      const saved = await updateShopDeliveryRadius(ownedShopId, nextRadiusKm);
      onNotify(
        `Maximum delivery radius updated to ${saved} km for ${ownedStore.nameEn}`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error
          ? err.message
          : 'Could not update delivery radius.'
      );
    } finally {
      setSavingRadius(false);
    }
  };

  const handleSaveMerchantUpi = async (
    upiId: string,
    merchantName: string
  ) => {
    if (!ownedShopId || !ownedStore) return;
    setSavingMerchantUpi(true);
    setPortalError(null);
    try {
      const saved = await updateShopMerchantUpiConfig(
        ownedShopId,
        upiId,
        merchantName
      );
      onNotify(
        `Saved Merchant UPI ID (${saved.merchantUpiId}) for ${ownedStore.nameEn}`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error
          ? err.message
          : 'Could not save Merchant UPI ID.'
      );
    } finally {
      setSavingMerchantUpi(false);
    }
  };

  const handleSaveShopTimingsAndStatus = async (payload: {
    openingTime: string;
    closingTime: string;
    manualStatus: ShopStatusMode;
  }) => {
    if (!ownedShopId || !ownedStore) return;
    setSavingShopTimings(true);
    setPortalError(null);
    try {
      const saved = await updateShopTimingsAndStatus(ownedShopId, payload);
      const nextStatus = evaluateLiveShopStatus(
        ownedStore,
        {
          ...(ownedShopDoc ?? {
            shopId: ownedShopId,
            nameEn: ownedStore.nameEn,
            ownerUid: user?.uid ?? '',
          }),
          openingTime: saved.openingTime,
          closingTime: saved.closingTime,
          manualStatus: saved.manualStatus,
        },
        new Date()
      );
      onNotify(
        `${ownedStore.nameEn} is now ${nextStatus.isOpen ? 'OPEN' : 'CLOSED'} (${nextStatus.formattedHoursEn})`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error
          ? err.message
          : 'Could not update shop timings and status.'
      );
    } finally {
      setSavingShopTimings(false);
    }
  };

  const handleVerifyUpiPayment = async (order: KiranaOrder, note: string) => {
    if (!user) return;
    setUpdatingOrderId(order.id);
    setPortalError(null);
    try {
      await verifyShopUpiPayment(
        order,
        user.uid,
        ownerAccount.name || user.displayName || 'Shop Owner',
        note
      );
      onNotify(
        `Verified UPI payment for Order ${order.orderNumber} — Order Confirmed`
      );
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not verify UPI payment.'
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleRejectUpiPayment = async (order: KiranaOrder, reason: string) => {
    if (!user) return;
    setUpdatingOrderId(order.id);
    setPortalError(null);
    try {
      await rejectShopUpiPayment(
        order,
        user.uid,
        ownerAccount.name || user.displayName || 'Shop Owner',
        reason
      );
      onNotify(`Rejected UPI payment for Order ${order.orderNumber}`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not reject UPI payment.'
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleMarkCodCashCollected = async (order: KiranaOrder) => {
    setUpdatingOrderId(order.id);
    setPortalError(null);
    try {
      await markCodOrderCashCollected(order);
      onNotify(`Marked Cash on Delivery paid for Order ${order.orderNumber}`);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Could not update COD payment status.'
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const navItems: {
    id: OwnerPortalSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count: number | null;
    alert?: boolean;
  }[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      count: null,
    },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: Package,
      count: dashboardStats.totalProducts,
    },
    {
      id: 'orders',
      label: 'Orders',
      icon: ClipboardList,
      count: dashboardStats.pendingOrders,
      alert: dashboardStats.pendingOrders > 0,
    },
    {
      id: 'payments',
      label: 'UPI Payments',
      icon: QrCode,
      count: awaitingUpiCount,
      alert: awaitingUpiCount > 0,
    },
    {
      id: 'demand',
      label: 'Demand Analytics',
      icon: Flame,
      count: null,
    },
    {
      id: 'restock',
      label: 'Smart Restock',
      icon: Sparkles,
      count:
        smartRestock.highDemandLowStock.length ||
        dashboardStats.lowAndOutStockCount,
      alert:
        smartRestock.highDemandLowStock.length > 0 ||
        dashboardStats.lowAndOutStockCount > 0,
    },
    {
      id: 'reports',
      label: 'Sales Reports',
      icon: BarChart3,
      count: null,
    },
  ];

  const containerInner = (
    <div
      className={
        fullPageMode
          ? 'flex min-h-screen w-full flex-col bg-[#FCFBF7]'
          : 'flex h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-3xl border border-[#E7E1D3] bg-[#FCFBF7] shadow-[0_24px_60px_-20px_rgba(31,36,31,0.28)]'
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Clean Green-Accented Top Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-[#DCE6DF] bg-white px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#236B48] text-white">
            <Store className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display truncate text-base sm:text-lg font-semibold text-[#1F241F]">
              {ownedStore
                ? ownedStore.nameEn
                : lang === 'kn'
                  ? 'ಅಂಗಡಿ ಮಾಲೀಕರ ಪೋರ್ಟಲ್'
                  : 'KiranaSetu Shop Owner Portal'}
            </h2>
            <p className="truncate text-[11px] text-[#5F645E]">
              {ownedStore
                ? `${ownedStore.areaEn} · Shop Owner Portal`
                : 'Select your neighborhood shop to manage inventory, orders & analytics'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Low-Stock Notifications Bell */}
          {ownedStore && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((p) => !p)}
                aria-label="Low-stock notifications"
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  totalStockAlertsCount > 0
                    ? 'border-[#EED9B7] bg-[#FEF9EE] text-[#9A5E08] hover:bg-[#FCEFD2]'
                    : 'border-[#E5DFD3] bg-[#FCFBF7] text-[#4D524C] hover:bg-[#F3EFE6]'
                }`}
              >
                <Bell className="h-4 w-4" />
                {totalStockAlertsCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B84A27] px-1 text-[9px] font-bold text-white tabular-nums">
                    {totalStockAlertsCount > 99 ? '99+' : totalStockAlertsCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-[#ECE7DC] bg-white p-3.5 shadow-xl z-40">
                  <div className="mb-2 flex items-center justify-between border-b border-[#F2EDE3] pb-2">
                    <span className="text-xs font-semibold text-[#1F241F]">
                      Stock Notifications ({totalStockAlertsCount})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNotifications(false)}
                      className="text-[#666B64] hover:text-[#1F241F]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {totalStockAlertsCount === 0 ? (
                    <p className="py-4 text-center text-xs text-[#236B48]">
                      All inventory items are well stocked.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <ul className="max-h-60 divide-y divide-[#F3EFE6] overflow-y-auto text-xs soft-scroll">
                        {[...stockAlerts.outOfStock, ...stockAlerts.lowStock]
                          .slice(0, 8)
                          .map((a) => (
                            <li
                              key={a.product.id}
                              className="flex items-center justify-between gap-2 py-2"
                            >
                              <span className="truncate font-medium text-[#1F241F]">
                                {a.product.nameEn}
                              </span>
                              <span
                                className={`shrink-0 text-[11px] font-semibold tabular-nums ${
                                  a.stockQty === 0
                                    ? 'text-[#B84A27]'
                                    : 'text-[#9A5E08]'
                                }`}
                              >
                                {a.stockQty === 0
                                  ? 'Out of Stock'
                                  : `${formatBaseQty(a.stockQty, a.unitConfig)} left`}
                              </span>
                            </li>
                          ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNotifications(false);
                          setActiveSection('restock');
                        }}
                        className="w-full rounded-xl bg-[#236B48] py-2 text-xs font-semibold text-white hover:bg-[#1B5539] cursor-pointer"
                      >
                        Open Smart Restock
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {user && (
            <div className="flex items-center gap-2 rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-2.5 py-1.5 text-xs">
              <span className="hidden max-w-[170px] truncate font-medium text-[#1F241F] lg:inline">
                {ownerAccount.name || ownerAccount.email || user.email}
              </span>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#FDF0EB] px-2.5 py-1 text-[11px] font-semibold text-[#B84A27] hover:bg-[#f9dfd4] cursor-pointer whitespace-nowrap"
              >
                <LogOut className="h-3 w-3" />
                <span>Log Out</span>
              </button>
            </div>
          )}

          {!fullPageMode && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Shop Owner Portal"
              className="rounded-xl border border-[#E5DFD3] bg-white p-2 text-[#4E534D] hover:bg-[#F8F5EE]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Error Banner */}
      {portalError && (
        <div className="flex items-center justify-between gap-2 border-b border-[#F2D4C8] bg-[#FDF0EB] px-6 py-2.5 text-xs text-[#8E3519]">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B84A27]" />
            {portalError}
          </span>
          <button
            type="button"
            onClick={() => setPortalError(null)}
            className="text-[#B84A27]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Body: Auth Gate -> URL Tamper 403 Block -> One-time Claim Gate -> Isolated Single-Shop Workspace */}
      {!user ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF5EE] text-[#236B48]">
            <Lock className="h-6 w-6" />
          </span>
          <h3 className="font-display mt-4 text-xl font-semibold text-[#1F241F]">
            Shop Owner Sign-In Required
          </h3>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-[#5F645E]">
            Please sign in with your Shop Owner email and password to manage
            your shop’s isolated inventory, incoming orders, demand analytics,
            and sales reports.
          </p>
        </div>
      ) : urlAccessForbidden ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center p-8 text-center"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 border border-rose-200 text-rose-700">
            <ShieldAlert className="h-7 w-7" />
          </span>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-rose-700">
            403 Forbidden
          </p>
          <h3 className="font-display mt-1 text-xl font-semibold text-[#1F241F]">
            Unauthorized Shop Access Blocked
          </h3>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-[#5F645E]">
            Your Shop Owner account is strictly authorized only for{' '}
            <strong className="text-[#1F241F]">
              {ownedStore ? ownedStore.nameEn : 'your own registered shop'}
            </strong>
            . Access to{' '}
            <code className="rounded bg-[#F3EFE6] px-1.5 py-0.5 text-[#1F241F]">
              {urlAccessForbidden.requestedShopRaw}
            </code>{' '}
            is forbidden.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {onReturnToOwnShop && (
              <button
                type="button"
                onClick={onReturnToOwnShop}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1B5539] cursor-pointer"
              >
                <Store className="h-3.5 w-3.5" />
                <span>
                  {ownedStore
                    ? `Return to ${ownedStore.nameEn}`
                    : 'Return to My Account'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-4 py-2.5 text-xs font-semibold text-[#464B45] hover:bg-[#F8F5EE] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      ) : !ownedShopId || !ownedStore ? (
        <div className="flex-1 overflow-y-auto p-6 soft-scroll">
          <div className="mx-auto max-w-2xl">
            <div className="mb-5 rounded-2xl border border-[#ECE7DC] bg-white p-5">
              <h3 className="font-display text-lg font-semibold text-[#1F241F]">
                Complete Your Shop Registration
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5F645E]">
                Bind your Shop Owner account to your single unclaimed Kirana shop.
                Once registered, all other shops and their data remain strictly hidden and inaccessible.
              </p>
            </div>

            {loadingSlots ? (
              <div className="rounded-2xl border border-[#ECE7DC] bg-white p-8 text-center text-xs text-[#5F645E]">
                Checking available shop registration slots...
              </div>
            ) : availableSlots.length === 0 ? (
              <div className="rounded-2xl border border-[#ECE7DC] bg-white p-8 text-center">
                <Lock className="mx-auto h-7 w-7 text-[#9EA29A]" />
                <h4 className="font-display mt-3 text-base font-semibold text-[#1F241F]">
                  No Unclaimed Shops Available
                </h4>
                <p className="mt-1 text-xs text-[#5F645E]">
                  All neighborhood shops are currently registered to their respective Shop Owners.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {availableSlots.map((slot) => {
                  const busy = claimingShopId === slot.shopId;
                  return (
                    <div
                      key={slot.shopId}
                      className="flex flex-col justify-between rounded-2xl border border-[#ECE7DC] bg-white p-5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF5EE] text-sm font-bold text-[#236B48]">
                            {STORE_MAP[slot.shopId]?.monogram ?? 'KS'}
                          </span>
                          <span className="text-[11px] font-semibold text-[#236B48]">
                            Available to Register
                          </span>
                        </div>
                        <h4 className="font-display mt-3 text-base font-semibold text-[#1F241F]">
                          {slot.nameEn}
                        </h4>
                        <p className="font-kannada text-xs text-[#666B64]">
                          {slot.nameKn} · {slot.areaEn}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={claimingShopId !== null}
                        onClick={() => void handleClaimShop(slot.shopId)}
                        className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? (
                          <span>Registering & Syncing Inventory...</span>
                        ) : (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Register {slot.nameEn}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col md:flex-row min-h-0">
          {/* Desktop Left Sidebar Navigation (Green Theme) */}
          <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col md:justify-between border-r border-[#ECE7DC] bg-white p-4">
            <nav className="space-y-1" aria-label="Shop Owner Navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#236B48] text-white'
                        : 'text-[#464B45] hover:bg-[#F4FAF6] hover:text-[#1E5C3E]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== null && item.count > 0 && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : item.alert
                              ? 'bg-[#FDF0EB] text-[#B84A27]'
                              : 'bg-[#F3EFE6] text-[#535852]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="space-y-2 border-t border-[#F0EBE1] pt-4">
              <div className="rounded-xl bg-[#F4FAF6] border border-[#DCEAE1] px-3 py-2.5 text-[11px]">
                <p className="font-semibold text-[#1B4F36]">
                  {ownedStore.nameEn}
                </p>
                <p className="mt-0.5 text-[#53685B] tabular-nums">
                  {dashboardStats.totalProducts} products ·{' '}
                  {dashboardStats.completedOrders} completed
                </p>
                <p className="mt-0.5 text-[#236B48] font-medium tabular-nums">
                  Delivery radius: {ownedDeliveryRadiusKm} km
                </p>
                {liveShopStatus && (
                  <p className="mt-1 flex items-center justify-between gap-1.5 text-[11px]">
                    <span className="text-[#53685B] tabular-nums truncate">
                      {liveShopStatus.formattedHoursEn}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        liveShopStatus.isOpen
                          ? 'bg-[#DCF0E3] text-[#1E5C3E]'
                          : 'bg-[#FBE2D8] text-[#9E3C1D]'
                      }`}
                    >
                      {liveShopStatus.isOpen ? 'OPEN' : 'CLOSED'}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 rounded-xl border border-[#DCEAE1] bg-[#FCFBF7] px-3 py-2 text-[11px] text-[#236B48]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="font-medium">Single-Shop Isolated Access</span>
              </div>
            </div>
          </aside>

          {/* Mobile Horizontal Tab Navigation */}
          <div className="flex md:hidden items-center justify-between gap-2 border-b border-[#ECE7DC] bg-white px-3 py-2 overflow-x-auto soft-scroll">
            <div className="flex items-center gap-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-[#236B48] bg-[#236B48] text-white'
                        : 'border-[#E5DFD3] bg-[#FCFBF7] text-[#464B45]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                    {item.count !== null && item.count > 0 && (
                      <span
                        className={`rounded px-1 text-[10px] font-bold tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-[#F3EFE6] text-[#464B45]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Content Viewport */}
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 soft-scroll">
            <div className="mx-auto max-w-6xl">
              {activeSection === 'dashboard' && liveShopStatus && (
                <OwnerDashboardTab
                  store={ownedStore}
                  stats={dashboardStats}
                  recentOrders={shopOrders}
                  demand30d={demand30d}
                  smartRestock={smartRestock}
                  weeklySeries={daily7Series}
                  updatingOrderId={updatingOrderId}
                  onAdvanceOrder={handleAdvanceOrder}
                  onNavigate={setActiveSection}
                  onQuickRestock={handleQuickRestock}
                  restockingId={restockingId}
                  deliveryRadiusKm={ownedDeliveryRadiusKm}
                  savingDeliveryRadius={savingRadius}
                  onSaveDeliveryRadius={handleSaveDeliveryRadius}
                  liveShopStatus={liveShopStatus}
                  savingShopTimings={savingShopTimings}
                  onSaveShopTimingsAndStatus={handleSaveShopTimingsAndStatus}
                  awaitingUpiCount={awaitingUpiCount}
                />
              )}

              {activeSection === 'inventory' && (
                <OwnerInventoryTab
                  ownedShopId={ownedShopId}
                  ownedStore={ownedStore}
                  shopCatalog={shopCatalog}
                  shopInventory={shopInventory}
                  shopCosts={shopCosts}
                  stockAlerts={stockAlerts}
                  onSaveInventoryRow={handleSaveInventoryRow}
                  onAddNewProduct={handleAddNewProduct}
                  onImportPdfCatalog={handleImportPdfCatalog}
                  onReceiveStock={handleReceiveStock}
                  onDeleteProduct={handleDeleteProduct}
                  onRestoreDeletedProduct={handleRestoreDeletedProduct}
                />
              )}

              {activeSection === 'orders' && (
                <OwnerOrdersTab
                  ownedStore={ownedStore}
                  shopOrders={shopOrders}
                  updatingOrderId={updatingOrderId}
                  onAdvanceOrder={handleAdvanceOrder}
                  onOpenUpiPayments={() => setActiveSection('payments')}
                  onMarkCodCashCollected={handleMarkCodCashCollected}
                />
              )}

              {activeSection === 'payments' && (
                <OwnerPaymentsTab
                  ownedStore={ownedStore}
                  merchantUpiId={ownedShopDoc?.merchantUpiId}
                  merchantUpiName={ownedShopDoc?.merchantUpiName}
                  shopOrders={shopOrders}
                  savingMerchantUpi={savingMerchantUpi}
                  processingOrderId={updatingOrderId}
                  onSaveMerchantUpi={handleSaveMerchantUpi}
                  onVerifyUpiPayment={handleVerifyUpiPayment}
                  onRejectUpiPayment={handleRejectUpiPayment}
                />
              )}

              {activeSection === 'demand' && (
                <OwnerDemandTab
                  ownedStore={ownedStore}
                  period={demandPeriod}
                  onPeriodChange={setDemandPeriod}
                  analytics={demandAnalytics}
                  periodSummaries={periodSummaries}
                  onQuickRestock={handleQuickRestock}
                  restockingId={restockingId}
                />
              )}

              {activeSection === 'restock' && (
                <OwnerRestockTab
                  ownedStore={ownedStore}
                  smartRestock={smartRestock}
                  stockAlerts={stockAlerts}
                  onQuickRestock={handleQuickRestock}
                  restockingId={restockingId}
                />
              )}

              {activeSection === 'reports' && (
                <OwnerSalesReportsTab
                  ownedStore={ownedStore}
                  shopOrders={shopOrders}
                  shopCosts={shopCosts}
                  catalogMap={catalogMap}
                  onOpenInventoryForCosts={() => setActiveSection('inventory')}
                />
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );

  if (fullPageMode) {
    return containerInner;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/30 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shop Owner Portal"
      onClick={onClose}
    >
      {containerInner}
    </div>
  );
};

import { Product } from '../data/products';
import { StoreId } from '../data/stores';
import {
  BaseUnit,
  KiranaOrder,
  ProductUnitConfig,
  ShopInventoryRecord,
  ShopProductCostRecord,
} from '../types';
import {
  computeLinePrice,
  formatBaseQty,
  resolveMinAlertBaseQty,
  resolveStockBaseQty,
  resolveUnitConfig,
} from './unitMath';

export interface DailySalesMetrics {
  todayRevenue: number;
  todayOrdersCount: number;
  completedCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalItemsSold: number;
  /** Real gross profit computed ONLY when cost prices exist for sold items */
  grossProfit: number | null;
  /** Partial gross profit computed across items that do have recorded cost prices */
  knownItemsGrossProfit: number;
  missingCostProductIds: string[];
  missingCostProductNames: string[];
  hasAnySalesToday: boolean;
}

export interface FastMovingEntry {
  productId: string;
  nameEn: string;
  nameKn: string;
  image: string;
  quantitySold: number;
  quantitySoldLabel: string;
  orderCount: number;
  salesValue: number;
  rank: number;
}

export type AnalyticsPeriod = 'today' | '7d' | '30d';
export type DemandPeriod = 'today' | '7d' | '30d' | 'all';
export type DemandTier = 'High Demand' | 'Medium Demand' | 'Low Demand';
export type StockHealthStatus = 'In Stock' | 'Low Stock' | 'Out of Stock';
export type SalesGranularity = 'daily' | 'weekly' | 'monthly';

export interface SalesPeriodSummary {
  period: DemandPeriod;
  label: string;
  revenue: number;
  ordersCount: number;
  completedCount: number;
  pendingCount: number;
  cancelledCount: number;
  itemsSold: number;
  avgOrderValue: number;
  estimatedProfit: number | null;
  missingCostCount: number;
}

export interface StockAlertItem {
  product: Product;
  stockQty: number;
  minStockAlert: number;
  unitConfig: ProductUnitConfig;
  available: boolean;
  price: number;
  expiryDate?: string;
  daysUntilExpiry?: number;
}

export interface StockAlertGroups {
  outOfStock: StockAlertItem[];
  lowStock: StockAlertItem[];
  approachingExpiry: StockAlertItem[];
}

export interface OwnerDashboardStats {
  totalOrders: number;
  pendingOrders: number;
  acceptedOrders: number;
  processingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  /** Real completed orders revenue (₹) */
  totalRevenue: number;
  /** Value of active in-progress orders (₹) */
  pendingPipelineRevenue: number;
  totalProducts: number;
  inStockProducts: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  /** Combined low + out of stock items needing attention */
  lowAndOutStockCount: number;
  estimatedCompletedProfit: number | null;
}

export interface ProductDemandEntry {
  product: Product;
  productId: string;
  nameEn: string;
  nameKn: string;
  category: string;
  image: string;
  completedOrderCount: number;
  quantitySoldBase: number;
  quantitySoldLabel: string;
  revenue: number;
  shareOfRevenuePct: number;
  demandTier: DemandTier;
  unitConfig: ProductUnitConfig;
  currentStockBase: number;
  currentStockLabel: string;
  minAlertBase: number;
  minAlertLabel: string;
  stockStatus: StockHealthStatus;
  price: number;
  stockValueRs: number;
  /** Average daily units sold (canonical base units) over last 30d completed orders */
  avgDailySoldBase30d: number;
  sold30dBase: number;
  sold30dLabel: string;
  sold30dOrderCount: number;
  daysOfStockLeft: number | null;
  needsRestock: boolean;
  recommendedRestockBase: number;
  recommendedRestockLabel: string;
  recommendationAlert: string;
}

export interface ProductDemandAnalytics {
  period: DemandPeriod;
  completedOrdersInPeriod: number;
  totalRevenueInPeriod: number;
  totalItemsSoldInPeriod: number;
  entries: ProductDemandEntry[];
  topSelling: ProductDemandEntry[];
  highDemandCount: number;
  mediumDemandCount: number;
  lowDemandCount: number;
  restockCandidates: ProductDemandEntry[];
}

export interface SmartRestockSummary {
  highDemandLowStock: ProductDemandEntry[];
  velocityRestockNeeded: ProductDemandEntry[];
  slowMovingProducts: ProductDemandEntry[];
  outOfStockCount: number;
  lowStockCount: number;
}

export interface SalesTimeBucket {
  key: string;
  label: string;
  fullLabel: string;
  revenue: number;
  ordersCount: number;
  itemsSold: number;
  profit: number | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function getStartOfTodayMs(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function getCutoffMs(period: DemandPeriod): number {
  if (period === 'all') return 0;
  if (period === 'today') return getStartOfTodayMs();
  if (period === '7d') return getStartOfTodayMs() - 6 * MS_PER_DAY;
  return getStartOfTodayMs() - 29 * MS_PER_DAY;
}

export function getStockHealthStatus(
  stockBaseQty: number,
  minAlertBaseQty: number,
  available: boolean
): StockHealthStatus {
  if (!available || stockBaseQty <= 0) return 'Out of Stock';
  if (stockBaseQty <= minAlertBaseQty) return 'Low Stock';
  return 'In Stock';
}

export function isOrderCompleted(status: KiranaOrder['status']): boolean {
  return status === 'Completed' || status === 'Delivered';
}

export function isOrderPendingLike(status: KiranaOrder['status']): boolean {
  return (
    !isOrderCompleted(status) &&
    status !== 'Cancelled' &&
    status !== 'Payment Pending' &&
    status !== 'Payment Failed' &&
    status !== 'Awaiting Payment Verification' &&
    status !== 'Payment Rejected'
  );
}

function roundToPracticalUnit(
  baseQty: number,
  unitConfig: ProductUnitConfig
): number {
  const step = Math.max(1, unitConfig.priceUnitBaseQty || unitConfig.stepBaseQty || 1);
  if (baseQty <= 0) return step;
  return Math.max(step, Math.ceil(baseQty / step) * step);
}

/**
 * Computes the 6 primary Shop Owner Dashboard KPIs strictly from real shop orders & live inventory.
 */
export function computeOwnerDashboardStats(
  orders: KiranaOrder[],
  products: Product[],
  shopInventory: Record<string, ShopInventoryRecord>,
  storeId: StoreId,
  costMap: Record<string, ShopProductCostRecord>
): OwnerDashboardStats {
  let pendingOrders = 0;
  let acceptedOrders = 0;
  let processingOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let totalRevenue = 0;
  let pendingPipelineRevenue = 0;
  let knownCompletedProfit = 0;
  let missingCostCount = 0;

  for (const order of orders) {
    const net = Math.max(0, order.subtotal - order.discount);
    if (
      order.status === 'Payment Pending' ||
      order.status === 'Awaiting Payment Verification'
    ) {
      continue;
    }
    if (
      order.status === 'Cancelled' ||
      order.status === 'Payment Failed' ||
      order.status === 'Payment Rejected'
    ) {
      cancelledOrders += 1;
      continue;
    }
    if (isOrderCompleted(order.status)) {
      completedOrders += 1;
      totalRevenue += net;
      const discountRatio =
        order.subtotal > 0 ? Math.min(1, order.discount / order.subtotal) : 0;
      for (const item of order.items) {
        const costRec = costMap[item.productId];
        if (!costRec || typeof costRec.costPrice !== 'number' || costRec.costPrice <= 0) {
          missingCostCount += 1;
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const billedUnits = item.quantity / priceBasis;
          const effectiveSell = item.unitPrice * (1 - discountRatio);
          knownCompletedProfit += (effectiveSell - costRec.costPrice) * billedUnits;
        }
      }
    } else {
      pendingOrders += 1;
      pendingPipelineRevenue += net;
      if (order.status === 'Accepted' || order.status === 'Order Confirmed') {
        acceptedOrders += 1;
      }
      if (
        order.status === 'Processing' ||
        order.status === 'Preparing' ||
        order.status === 'Preparing Your Order' ||
        order.status === 'Ready for Pickup' ||
        order.status === 'Out for Delivery' ||
        order.status === 'Out for Shop Delivery'
      ) {
        processingOrders += 1;
      }
    }
  }

  let inStockProducts = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;

  for (const product of products) {
    const inv = shopInventory[product.id];
    const stockBase = resolveStockBaseQty(product, storeId, inv);
    const minAlertBase = resolveMinAlertBaseQty(product, inv);
    const avail = stockBase > 0 && !inv?.deleted;
    const status = getStockHealthStatus(stockBase, minAlertBase, avail);
    if (status === 'In Stock') inStockProducts += 1;
    else if (status === 'Low Stock') lowStockProducts += 1;
    else outOfStockProducts += 1;
  }

  return {
    totalOrders: orders.length,
    pendingOrders,
    acceptedOrders,
    processingOrders,
    completedOrders,
    cancelledOrders,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    pendingPipelineRevenue: Math.round(pendingPipelineRevenue * 100) / 100,
    totalProducts: products.length,
    inStockProducts,
    lowStockProducts,
    outOfStockProducts,
    lowAndOutStockCount: lowStockProducts + outOfStockProducts,
    estimatedCompletedProfit:
      completedOrders === 0
        ? 0
        : missingCostCount === 0
          ? Math.round(knownCompletedProfit * 100) / 100
          : null,
  };
}

/**
 * Computes full Product Demand Analytics strictly from actual COMPLETED orders
 * combined with live per-shop inventory levels to classify High/Medium/Low demand
 * and calculate data-driven restocking recommendations.
 */
export function computeProductDemandAnalytics(
  orders: KiranaOrder[],
  products: Product[],
  shopInventory: Record<string, ShopInventoryRecord>,
  storeId: StoreId,
  period: DemandPeriod
): ProductDemandAnalytics {
  const periodCutoff = getCutoffMs(period);
  const cutoff30d = getCutoffMs('30d');

  const completedOrdersAll = orders.filter((o) => isOrderCompleted(o.status));
  const completedInPeriod = completedOrdersAll.filter(
    (o) => o.createdAtMs >= periodCutoff
  );
  const completed30d = completedOrdersAll.filter(
    (o) => o.createdAtMs >= cutoff30d
  );

  // Aggregate sales strictly from Completed orders for selected period
  const periodAgg = new Map<
    string,
    { orderCount: number; qtyBase: number; revenue: number; baseUnit?: BaseUnit }
  >();
  let totalRevenueInPeriod = 0;
  let totalItemsSoldInPeriod = 0;

  for (const order of completedInPeriod) {
    totalRevenueInPeriod += Math.max(0, order.subtotal - order.discount);
    for (const item of order.items) {
      totalItemsSoldInPeriod += 1;
      const prev = periodAgg.get(item.productId);
      if (prev) {
        prev.orderCount += 1;
        prev.qtyBase += item.quantity;
        prev.revenue += item.lineTotal;
      } else {
        periodAgg.set(item.productId, {
          orderCount: 1,
          qtyBase: item.quantity,
          revenue: item.lineTotal,
          baseUnit: item.baseUnit,
        });
      }
    }
  }

  // Aggregate 30-day rolling completed sales for velocity & restock math
  const agg30d = new Map<string, { orderCount: number; qtyBase: number }>();
  let earliest30dMs = Date.now();
  for (const order of completed30d) {
    if (order.createdAtMs < earliest30dMs) earliest30dMs = order.createdAtMs;
    for (const item of order.items) {
      const prev = agg30d.get(item.productId);
      if (prev) {
        prev.orderCount += 1;
        prev.qtyBase += item.quantity;
      } else {
        agg30d.set(item.productId, {
          orderCount: 1,
          qtyBase: item.quantity,
        });
      }
    }
  }

  // Active observation days (at least 1 day, up to 30 days) for realistic daily run rate
  const observedDays =
    completed30d.length > 0
      ? Math.min(30, Math.max(1, Math.ceil((Date.now() - earliest30dMs) / MS_PER_DAY)))
      : 30;

  // Build product list including any historical completed products even if deleted
  const productMap = new Map<string, Product>();
  for (const p of products) productMap.set(p.id, p);

  // Determine demand tier thresholds across sold products in period
  const soldMetrics = Array.from(periodAgg.entries())
    .map(([pid, m]) => ({ pid, orderCount: m.orderCount, revenue: m.revenue }))
    .sort((a, b) =>
      b.orderCount !== a.orderCount ? b.orderCount - a.orderCount : b.revenue - a.revenue
    );

  const maxOrderCount = soldMetrics[0]?.orderCount ?? 0;
  const highDemandIds = new Set<string>();
  const mediumDemandIds = new Set<string>();

  if (soldMetrics.length > 0 && maxOrderCount > 0) {
    const highCutoffIndex = Math.max(1, Math.ceil(soldMetrics.length * 0.3));
    const medCutoffIndex = Math.max(
      highCutoffIndex,
      Math.ceil(soldMetrics.length * 0.75)
    );
    soldMetrics.forEach((m, idx) => {
      if (
        idx < highCutoffIndex &&
        (m.orderCount >= Math.max(2, Math.ceil(maxOrderCount * 0.6)) ||
          maxOrderCount === 1)
      ) {
        highDemandIds.add(m.pid);
      } else if (idx < medCutoffIndex || m.orderCount >= 1) {
        mediumDemandIds.add(m.pid);
      }
    });
  }

  const entries: ProductDemandEntry[] = products.map((product) => {
    const inv = shopInventory[product.id];
    const unitConfig = resolveUnitConfig(product, inv);
    const currentStockBase = resolveStockBaseQty(product, storeId, inv);
    const minAlertBase = resolveMinAlertBaseQty(product, inv);
    const available = currentStockBase > 0 && !inv?.deleted;
    const stockStatus = getStockHealthStatus(currentStockBase, minAlertBase, available);
    const price = inv && inv.price > 0 ? inv.price : product.price;
    const stockValueRs = Math.round(computeLinePrice(currentStockBase, price, unitConfig));

    const pAgg = periodAgg.get(product.id);
    const completedOrderCount = pAgg?.orderCount ?? 0;
    const quantitySoldBase = pAgg?.qtyBase ?? 0;
    const revenue = Math.round((pAgg?.revenue ?? 0) * 100) / 100;
    const shareOfRevenuePct =
      totalRevenueInPeriod > 0
        ? Math.round((revenue / totalRevenueInPeriod) * 1000) / 10
        : 0;

    const d30 = agg30d.get(product.id);
    const sold30dBase = d30?.qtyBase ?? 0;
    const sold30dOrderCount = d30?.orderCount ?? 0;
    const avgDailySoldBase30d = sold30dBase > 0 ? sold30dBase / observedDays : 0;

    let demandTier: DemandTier = 'Low Demand';
    if (highDemandIds.has(product.id)) demandTier = 'High Demand';
    else if (mediumDemandIds.has(product.id)) demandTier = 'Medium Demand';

    const daysOfStockLeft =
      avgDailySoldBase30d > 0
        ? Math.floor(currentStockBase / avgDailySoldBase30d)
        : null;

    // Restock calculation strictly driven by real sales velocity + safety stock
    const targetDaysCoverage = demandTier === 'High Demand' ? 14 : 10;
    const salesTargetStock =
      avgDailySoldBase30d > 0
        ? Math.ceil(avgDailySoldBase30d * targetDaysCoverage) + minAlertBase
        : Math.max(minAlertBase * 2, unitConfig.priceUnitBaseQty * 5);

    const deficitBase = Math.max(0, salesTargetStock - currentStockBase);
    const needsRestock =
      stockStatus === 'Out of Stock' ||
      stockStatus === 'Low Stock' ||
      (daysOfStockLeft !== null && daysOfStockLeft <= 7);

    const recommendedRestockBase = needsRestock
      ? roundToPracticalUnit(
          Math.max(deficitBase, minAlertBase, unitConfig.priceUnitBaseQty),
          unitConfig
        )
      : 0;

    const currentStockLabel = formatBaseQty(currentStockBase, unitConfig);
    const minAlertLabel = formatBaseQty(minAlertBase, unitConfig);
    const quantitySoldLabel =
      quantitySoldBase > 0 ? formatBaseQty(quantitySoldBase, unitConfig) : '0';
    const sold30dLabel =
      sold30dBase > 0 ? formatBaseQty(sold30dBase, unitConfig) : '0';
    const recommendedRestockLabel =
      recommendedRestockBase > 0
        ? formatBaseQty(recommendedRestockBase, unitConfig)
        : '—';

    let recommendationAlert = 'Stock levels are aligned with current demand.';
    if (
      (demandTier === 'High Demand' || sold30dOrderCount >= 2) &&
      (stockStatus === 'Low Stock' || stockStatus === 'Out of Stock')
    ) {
      recommendationAlert = 'High demand: Consider restocking this product.';
    } else if (stockStatus === 'Out of Stock') {
      recommendationAlert = 'Out of stock: Replenish to avoid missed customer orders.';
    } else if (daysOfStockLeft !== null && daysOfStockLeft <= 7) {
      recommendationAlert = `Selling fast (~${daysOfStockLeft} day${daysOfStockLeft === 1 ? '' : 's'} of stock left based on recent sales).`;
    } else if (stockStatus === 'Low Stock') {
      recommendationAlert = 'Below minimum stock threshold — schedule restock soon.';
    }

    return {
      product,
      productId: product.id,
      nameEn: product.nameEn,
      nameKn: product.nameKn,
      category: product.category,
      image: product.image,
      completedOrderCount,
      quantitySoldBase,
      quantitySoldLabel,
      revenue,
      shareOfRevenuePct,
      demandTier,
      unitConfig,
      currentStockBase,
      currentStockLabel,
      minAlertBase,
      minAlertLabel,
      stockStatus,
      price,
      stockValueRs,
      avgDailySoldBase30d,
      sold30dBase,
      sold30dLabel,
      sold30dOrderCount,
      daysOfStockLeft,
      needsRestock,
      recommendedRestockBase,
      recommendedRestockLabel,
      recommendationAlert,
    };
  });

  // Sort primarily by purchase frequency (completedOrderCount), then revenue, then quantity sold
  entries.sort((a, b) => {
    if (b.completedOrderCount !== a.completedOrderCount) {
      return b.completedOrderCount - a.completedOrderCount;
    }
    if (b.revenue !== a.revenue) return b.revenue - a.revenue;
    if (b.quantitySoldBase !== a.quantitySoldBase) {
      return b.quantitySoldBase - a.quantitySoldBase;
    }
    return a.nameEn.localeCompare(b.nameEn);
  });

  const topSelling = entries.filter((e) => e.completedOrderCount > 0);
  const highDemandCount = entries.filter((e) => e.demandTier === 'High Demand').length;
  const mediumDemandCount = entries.filter((e) => e.demandTier === 'Medium Demand').length;
  const lowDemandCount = entries.filter((e) => e.demandTier === 'Low Demand').length;

  const restockCandidates = entries
    .filter((e) => e.needsRestock)
    .sort((a, b) => {
      // Prioritize High Demand + Out/Low Stock first
      const score = (x: ProductDemandEntry) =>
        (x.demandTier === 'High Demand' ? 100 : x.demandTier === 'Medium Demand' ? 50 : 0) +
        (x.stockStatus === 'Out of Stock' ? 40 : x.stockStatus === 'Low Stock' ? 25 : 10) +
        x.sold30dOrderCount * 5;
      return score(b) - score(a);
    });

  return {
    period,
    completedOrdersInPeriod: completedInPeriod.length,
    totalRevenueInPeriod: Math.round(totalRevenueInPeriod * 100) / 100,
    totalItemsSoldInPeriod,
    entries,
    topSelling,
    highDemandCount,
    mediumDemandCount,
    lowDemandCount,
    restockCandidates,
  };
}

/**
 * Computes Smart Stock Recommendations directly from real completed sales & live inventory.
 */
export function computeSmartRestockSummary(
  demandAnalytics30d: ProductDemandAnalytics
): SmartRestockSummary {
  const highDemandLowStock = demandAnalytics30d.entries
    .filter(
      (e) =>
        (e.demandTier === 'High Demand' ||
          (e.demandTier === 'Medium Demand' && e.sold30dOrderCount >= 1)) &&
        (e.stockStatus === 'Low Stock' || e.stockStatus === 'Out of Stock')
    )
    .sort((a, b) => b.sold30dOrderCount - a.sold30dOrderCount || b.revenue - a.revenue);

  const highIds = new Set(highDemandLowStock.map((e) => e.productId));

  const velocityRestockNeeded = demandAnalytics30d.entries
    .filter(
      (e) =>
        !highIds.has(e.productId) &&
        e.daysOfStockLeft !== null &&
        e.daysOfStockLeft <= 7
    )
    .sort(
      (a, b) =>
        (a.daysOfStockLeft ?? 999) - (b.daysOfStockLeft ?? 999) ||
        b.sold30dOrderCount - a.sold30dOrderCount
    );

  // Stocked items that have not sold frequently (0 completed sales in last 30 days)
  const slowMovingProducts = demandAnalytics30d.entries
    .filter((e) => e.currentStockBase > 0 && e.sold30dOrderCount === 0)
    .sort((a, b) => b.stockValueRs - a.stockValueRs);

  const outOfStockCount = demandAnalytics30d.entries.filter(
    (e) => e.stockStatus === 'Out of Stock'
  ).length;
  const lowStockCount = demandAnalytics30d.entries.filter(
    (e) => e.stockStatus === 'Low Stock'
  ).length;

  return {
    highDemandLowStock,
    velocityRestockNeeded,
    slowMovingProducts,
    outOfStockCount,
    lowStockCount,
  };
}

/**
 * Builds real time-series sales buckets (Daily 7d, Weekly 4w, Monthly 6m)
 * strictly from actual COMPLETED orders.
 */
export function computeSalesPerformanceSeries(
  orders: KiranaOrder[],
  costMap: Record<string, ShopProductCostRecord>,
  granularity: SalesGranularity
): SalesTimeBucket[] {
  const completed = orders.filter((o) => isOrderCompleted(o.status));
  const now = new Date();
  const buckets: {
    key: string;
    label: string;
    fullLabel: string;
    startMs: number;
    endMs: number;
  }[] = [];

  if (granularity === 'daily') {
    const startToday = getStartOfTodayMs();
    for (let i = 6; i >= 0; i--) {
      const startMs = startToday - i * MS_PER_DAY;
      const endMs = startMs + MS_PER_DAY - 1;
      const d = new Date(startMs);
      buckets.push({
        key: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
        label:
          i === 0
            ? 'Today'
            : d.toLocaleDateString('en-IN', { weekday: 'short' }),
        fullLabel: d.toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }),
        startMs,
        endMs,
      });
    }
  } else if (granularity === 'weekly') {
    const endOfToday = getStartOfTodayMs() + MS_PER_DAY - 1;
    for (let w = 3; w >= 0; w--) {
      const endMs = endOfToday - w * 7 * MS_PER_DAY;
      const startMs = endMs - 7 * MS_PER_DAY + 1;
      const sd = new Date(startMs);
      const ed = new Date(endMs);
      buckets.push({
        key: `w-${w}`,
        label: w === 0 ? 'This Week' : `${w}w ago`,
        fullLabel: `${sd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${ed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
        startMs,
        endMs,
      });
    }
  } else {
    for (let m = 5; m >= 0; m--) {
      const first = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const nextFirst = new Date(now.getFullYear(), now.getMonth() - m + 1, 1);
      buckets.push({
        key: `${first.getFullYear()}-${first.getMonth() + 1}`,
        label: first.toLocaleDateString('en-IN', { month: 'short' }),
        fullLabel: first.toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
        }),
        startMs: first.getTime(),
        endMs: nextFirst.getTime() - 1,
      });
    }
  }

  return buckets.map((b) => {
    const scoped = completed.filter(
      (o) => o.createdAtMs >= b.startMs && o.createdAtMs <= b.endMs
    );
    let revenue = 0;
    let itemsSold = 0;
    let knownProfit = 0;
    let missingCost = false;

    for (const order of scoped) {
      revenue += Math.max(0, order.subtotal - order.discount);
      const discountRatio =
        order.subtotal > 0 ? Math.min(1, order.discount / order.subtotal) : 0;
      for (const item of order.items) {
        itemsSold += 1;
        const costRec = costMap[item.productId];
        if (!costRec || typeof costRec.costPrice !== 'number' || costRec.costPrice <= 0) {
          missingCost = true;
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const billedUnits = item.quantity / priceBasis;
          const effectiveSell = item.unitPrice * (1 - discountRatio);
          knownProfit += (effectiveSell - costRec.costPrice) * billedUnits;
        }
      }
    }

    return {
      key: b.key,
      label: b.label,
      fullLabel: b.fullLabel,
      revenue: Math.round(revenue * 100) / 100,
      ordersCount: scoped.length,
      itemsSold,
      profit:
        scoped.length === 0
          ? 0
          : missingCost
            ? null
            : Math.round(knownProfit * 100) / 100,
    };
  });
}

export function computeDailySalesAndProfit(
  orders: KiranaOrder[],
  costMap: Record<string, ShopProductCostRecord>
): DailySalesMetrics {
  const startOfToday = getStartOfTodayMs();
  const todayOrders = orders.filter((o) => o.createdAtMs >= startOfToday);

  let todayRevenue = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let totalItemsSold = 0;
  let knownItemsGrossProfit = 0;
  const missingCostMap = new Map<string, string>();

  for (const order of todayOrders) {
    if (
      order.status === 'Payment Pending' ||
      order.status === 'Awaiting Payment Verification'
    ) {
      continue;
    }
    if (
      order.status === 'Cancelled' ||
      order.status === 'Payment Failed' ||
      order.status === 'Payment Rejected'
    ) {
      cancelledCount += 1;
      continue;
    }

    if (isOrderCompleted(order.status)) {
      completedCount += 1;
      const orderNetSales = Math.max(0, order.subtotal - order.discount);
      todayRevenue += orderNetSales;

      const discountRatio =
        order.subtotal > 0 ? Math.min(1, order.discount / order.subtotal) : 0;

      for (const item of order.items) {
        totalItemsSold += 1;
        const costRec = costMap[item.productId];
        if (!costRec || typeof costRec.costPrice !== 'number' || costRec.costPrice <= 0) {
          missingCostMap.set(item.productId, item.nameEn);
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const billedUnits = item.quantity / priceBasis;
          const effectiveUnitSell = item.unitPrice * (1 - discountRatio);
          knownItemsGrossProfit += (effectiveUnitSell - costRec.costPrice) * billedUnits;
        }
      }
    } else {
      pendingCount += 1;
    }
  }

  const missingCostProductIds = Array.from(missingCostMap.keys());
  const missingCostProductNames = Array.from(missingCostMap.values());

  return {
    todayRevenue: Math.round(todayRevenue * 100) / 100,
    todayOrdersCount: todayOrders.length,
    completedCount,
    pendingCount,
    cancelledCount,
    totalItemsSold,
    grossProfit:
      completedCount === 0
        ? 0
        : missingCostProductIds.length === 0
          ? Math.round(knownItemsGrossProfit * 100) / 100
          : null,
    knownItemsGrossProfit: Math.round(knownItemsGrossProfit * 100) / 100,
    missingCostProductIds,
    missingCostProductNames,
    hasAnySalesToday: completedCount > 0,
  };
}

export function computeFastMovingProducts(
  orders: KiranaOrder[],
  period: DemandPeriod,
  catalogMap: Record<string, Product>
): FastMovingEntry[] {
  const cutoffMs = getCutoffMs(period);

  const totals = new Map<
    string,
    {
      productId: string;
      nameEn: string;
      nameKn: string;
      image: string;
      quantitySold: number;
      orderCount: number;
      baseUnit?: BaseUnit;
      salesValue: number;
    }
  >();

  for (const order of orders) {
    if (!isOrderCompleted(order.status)) continue;
    if (order.createdAtMs < cutoffMs) continue;

    for (const item of order.items) {
      const catProd = catalogMap[item.productId];
      const existing = totals.get(item.productId);
      if (existing) {
        existing.quantitySold += item.quantity;
        existing.orderCount += 1;
        existing.salesValue += item.lineTotal;
      } else {
        totals.set(item.productId, {
          productId: item.productId,
          nameEn: catProd?.nameEn ?? item.nameEn,
          nameKn: catProd?.nameKn ?? item.nameKn,
          image: catProd?.image ?? item.image,
          quantitySold: item.quantity,
          orderCount: 1,
          baseUnit: item.baseUnit,
          salesValue: item.lineTotal,
        });
      }
    }
  }

  return Array.from(totals.values())
    .sort((a, b) =>
      b.orderCount !== a.orderCount
        ? b.orderCount - a.orderCount
        : b.salesValue - a.salesValue
    )
    .map((entry, idx) => {
      const qtyLabel = entry.baseUnit
        ? formatBaseQty(entry.quantitySold, {
            baseUnit: entry.baseUnit,
            sellingUnit:
              entry.baseUnit === 'g'
                ? 'kg'
                : entry.baseUnit === 'ml'
                  ? 'L'
                  : 'pcs',
          })
        : `${entry.quantitySold} units`;
      return {
        productId: entry.productId,
        nameEn: entry.nameEn,
        nameKn: entry.nameKn,
        image: entry.image,
        quantitySold: entry.quantitySold,
        quantitySoldLabel: qtyLabel,
        orderCount: entry.orderCount,
        salesValue: Math.round(entry.salesValue * 100) / 100,
        rank: idx + 1,
      };
    });
}

/**
 * Ranks best-selling products strictly by highest total sales revenue (₹)
 * from actual COMPLETED customer orders.
 */
export function computeBestSellingProducts(
  orders: KiranaOrder[],
  period: DemandPeriod,
  catalogMap: Record<string, Product>
): FastMovingEntry[] {
  const entries = computeFastMovingProducts(orders, period, catalogMap);
  return [...entries]
    .sort((a, b) =>
      b.salesValue !== a.salesValue
        ? b.salesValue - a.salesValue
        : b.orderCount - a.orderCount
    )
    .map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
}

/**
 * Computes real Daily, Weekly (7 days), Monthly (30 days), or All-Time completed sales & profit summaries.
 */
export function computeSalesPeriodSummary(
  orders: KiranaOrder[],
  costMap: Record<string, ShopProductCostRecord>,
  period: DemandPeriod
): SalesPeriodSummary {
  const cutoffMs = getCutoffMs(period);

  const label =
    period === 'today'
      ? 'Daily (Today)'
      : period === '7d'
        ? 'Weekly (Last 7 Days)'
        : period === '30d'
          ? 'Monthly (Last 30 Days)'
          : 'All-Time Completed';

  const scoped = orders.filter((o) => o.createdAtMs >= cutoffMs);
  let revenue = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let itemsSold = 0;
  let knownProfit = 0;
  const missingIds = new Set<string>();

  for (const order of scoped) {
    if (
      order.status === 'Payment Pending' ||
      order.status === 'Awaiting Payment Verification'
    ) {
      continue;
    }
    if (
      order.status === 'Cancelled' ||
      order.status === 'Payment Failed' ||
      order.status === 'Payment Rejected'
    ) {
      cancelledCount += 1;
      continue;
    }
    if (isOrderCompleted(order.status)) {
      completedCount += 1;
      revenue += Math.max(0, order.subtotal - order.discount);
      const discountRatio =
        order.subtotal > 0 ? Math.min(1, order.discount / order.subtotal) : 0;

      for (const item of order.items) {
        itemsSold += 1;
        const costRec = costMap[item.productId];
        if (!costRec || typeof costRec.costPrice !== 'number' || costRec.costPrice <= 0) {
          missingIds.add(item.productId);
        } else {
          const priceBasis = Math.max(1, Number(item.priceUnitBaseQty ?? 1));
          const billedUnits = item.quantity / priceBasis;
          const effectiveSell = item.unitPrice * (1 - discountRatio);
          knownProfit += (effectiveSell - costRec.costPrice) * billedUnits;
        }
      }
    } else {
      pendingCount += 1;
    }
  }

  const avgOrderValue =
    completedCount > 0 ? Math.round((revenue / completedCount) * 100) / 100 : 0;

  return {
    period,
    label,
    revenue: Math.round(revenue * 100) / 100,
    ordersCount: scoped.length,
    completedCount,
    pendingCount,
    cancelledCount,
    itemsSold,
    avgOrderValue,
    estimatedProfit:
      completedCount === 0
        ? 0
        : missingIds.size === 0
          ? Math.round(knownProfit * 100) / 100
          : null,
    missingCostCount: missingIds.size,
  };
}

export function computeStockAlerts(
  products: Product[],
  shopInventory: Record<string, ShopInventoryRecord>,
  storeId: StoreId,
  expiryWindowDays = 14
): StockAlertGroups {
  const outOfStock: StockAlertItem[] = [];
  const lowStock: StockAlertItem[] = [];
  const approachingExpiry: StockAlertItem[] = [];

  const todayMidnight = getStartOfTodayMs();

  for (const product of products) {
    const inv = shopInventory[product.id];
    const unitConfig = resolveUnitConfig(product, inv);
    const stockQty = resolveStockBaseQty(product, storeId, inv);
    const minStockAlert = resolveMinAlertBaseQty(product, inv);
    const available = stockQty > 0 && !inv?.deleted;
    const price = inv && inv.price > 0 ? inv.price : product.price;
    const expiryDate = inv?.expiryDate;

    let daysUntilExpiry: number | undefined;
    if (expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      const [y, m, d] = expiryDate.split('-').map(Number);
      const expMs = new Date(y, m - 1, d).getTime();
      daysUntilExpiry = Math.ceil((expMs - todayMidnight) / MS_PER_DAY);
    }

    const alertItem: StockAlertItem = {
      product,
      stockQty,
      minStockAlert,
      unitConfig,
      available,
      price,
      expiryDate,
      daysUntilExpiry,
    };

    if (!available || stockQty === 0) {
      outOfStock.push(alertItem);
    } else if (stockQty <= minStockAlert) {
      lowStock.push(alertItem);
    }

    if (
      typeof daysUntilExpiry === 'number' &&
      daysUntilExpiry <= expiryWindowDays
    ) {
      approachingExpiry.push(alertItem);
    }
  }

  lowStock.sort((a, b) => a.stockQty - b.stockQty);
  approachingExpiry.sort(
    (a, b) => (a.daysUntilExpiry ?? 999) - (b.daysUntilExpiry ?? 999)
  );

  return { outOfStock, lowStock, approachingExpiry };
}

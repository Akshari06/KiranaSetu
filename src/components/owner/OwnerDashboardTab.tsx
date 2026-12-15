import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  IndianRupee,
  Loader2,
  MapPin,
  Package,
  Radar,
  Save,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { ProductImage } from '../ProductImage';
import {
  MAX_DELIVERY_RADIUS_KM,
  MIN_DELIVERY_RADIUS_KM,
  StoreInfo,
} from '../../data/stores';
import {
  KiranaOrder,
  OrderStatus,
  PaymentStatus,
  ShopStatusMode,
} from '../../types';
import {
  evaluateLiveShopStatus,
  formatTime12h,
  isValidHHMM,
  LiveShopStatusInfo,
} from '../../utils/shopHours';
import {
  OwnerDashboardStats,
  ProductDemandAnalytics,
  SalesTimeBucket,
  SmartRestockSummary,
} from '../../utils/shopAnalytics';
import { SalesPerformanceChart } from './OwnerCharts';

export type OwnerPortalSection =
  | 'dashboard'
  | 'inventory'
  | 'orders'
  | 'payments'
  | 'demand'
  | 'restock'
  | 'reports';

interface OwnerDashboardTabProps {
  store: StoreInfo;
  stats: OwnerDashboardStats;
  recentOrders: KiranaOrder[];
  demand30d: ProductDemandAnalytics;
  smartRestock: SmartRestockSummary;
  weeklySeries: SalesTimeBucket[];
  updatingOrderId: string | null;
  onAdvanceOrder: (
    order: KiranaOrder,
    nextStatus: OrderStatus,
    nextPaymentStatus?: PaymentStatus
  ) => Promise<void>;
  onNavigate: (section: OwnerPortalSection) => void;
  onQuickRestock: (productId: string, addBaseQty: number) => Promise<void>;
  restockingId: string | null;
  deliveryRadiusKm: number;
  savingDeliveryRadius: boolean;
  onSaveDeliveryRadius: (radiusKm: number) => Promise<void>;
  liveShopStatus: LiveShopStatusInfo;
  savingShopTimings: boolean;
  onSaveShopTimingsAndStatus: (payload: {
    openingTime: string;
    closingTime: string;
    manualStatus: ShopStatusMode;
  }) => Promise<void>;
  awaitingUpiCount?: number;
}

const RADIUS_PRESETS_KM = [1, 2, 3, 5, 10];

export const OwnerDashboardTab: React.FC<OwnerDashboardTabProps> = ({
  store,
  stats,
  recentOrders,
  demand30d,
  smartRestock,
  weeklySeries,
  updatingOrderId,
  onAdvanceOrder,
  onNavigate,
  onQuickRestock,
  restockingId,
  deliveryRadiusKm,
  savingDeliveryRadius,
  onSaveDeliveryRadius,
  liveShopStatus,
  savingShopTimings,
  onSaveShopTimingsAndStatus,
  awaitingUpiCount = 0,
}) => {
  const [radiusInput, setRadiusInput] = useState<string>(
    String(deliveryRadiusKm)
  );
  const [radiusError, setRadiusError] = useState<string | null>(null);
  const [openingInput, setOpeningInput] = useState<string>(
    liveShopStatus.openingTime
  );
  const [closingInput, setClosingInput] = useState<string>(
    liveShopStatus.closingTime
  );
  const [timingsError, setTimingsError] = useState<string | null>(null);

  useEffect(() => {
    setRadiusInput(String(deliveryRadiusKm));
  }, [deliveryRadiusKm]);

  useEffect(() => {
    setOpeningInput(liveShopStatus.openingTime);
    setClosingInput(liveShopStatus.closingTime);
  }, [liveShopStatus.openingTime, liveShopStatus.closingTime]);

  const parsedRadius = Number(radiusInput);
  const hasRadiusChange =
    Number.isFinite(parsedRadius) &&
    Math.abs(Math.round(parsedRadius * 10) / 10 - deliveryRadiusKm) > 0.001;

  const hasTimingChange =
    openingInput !== liveShopStatus.openingTime ||
    closingInput !== liveShopStatus.closingTime;

  const previewLiveStatus = evaluateLiveShopStatus(store, {
    shopId: store.id,
    nameEn: store.nameEn,
    ownerUid: '',
    openingTime: isValidHHMM(openingInput)
      ? openingInput
      : liveShopStatus.openingTime,
    closingTime: isValidHHMM(closingInput)
      ? closingInput
      : liveShopStatus.closingTime,
    manualStatus: liveShopStatus.manualStatus,
  });

  const handleSubmitTimings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidHHMM(openingInput) || !isValidHHMM(closingInput)) {
      setTimingsError('Please select valid opening and closing times.');
      return;
    }
    if (openingInput === closingInput) {
      setTimingsError('Opening time and closing time cannot be the same.');
      return;
    }
    setTimingsError(null);
    await onSaveShopTimingsAndStatus({
      openingTime: openingInput,
      closingTime: closingInput,
      manualStatus: liveShopStatus.manualStatus,
    });
  };

  const handleSelectStatusMode = async (mode: ShopStatusMode) => {
    const validOpen = isValidHHMM(openingInput)
      ? openingInput
      : liveShopStatus.openingTime;
    const validClose = isValidHHMM(closingInput)
      ? closingInput
      : liveShopStatus.closingTime;
    if (validOpen === validClose) {
      setTimingsError('Opening time and closing time cannot be the same.');
      return;
    }
    setTimingsError(null);
    await onSaveShopTimingsAndStatus({
      openingTime: validOpen,
      closingTime: validClose,
      manualStatus: mode,
    });
  };

  const handleSubmitRadius = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(radiusInput);
    if (
      !Number.isFinite(num) ||
      num < MIN_DELIVERY_RADIUS_KM ||
      num > MAX_DELIVERY_RADIUS_KM
    ) {
      setRadiusError(
        `Enter a valid radius between ${MIN_DELIVERY_RADIUS_KM} km and ${MAX_DELIVERY_RADIUS_KM} km.`
      );
      return;
    }
    setRadiusError(null);
    await onSaveDeliveryRadius(num);
  };
  const incomingPending = recentOrders
    .filter(
      (o) =>
        o.status !== 'Completed' &&
        o.status !== 'Delivered' &&
        o.status !== 'Cancelled' &&
        o.status !== 'Payment Rejected' &&
        o.status !== 'Payment Failed' &&
        o.status !== 'Payment Pending'
    )
    .slice(0, 4);

  const summaryCards = [
    {
      label: 'Total Orders',
      value: String(stats.totalOrders),
      sub: `${stats.cancelledOrders} cancelled`,
      icon: ClipboardList,
      tone: 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('orders'),
    },
    {
      label: 'Pending Orders',
      value: String(stats.pendingOrders),
      sub:
        stats.pendingOrders > 0
          ? `₹${stats.pendingPipelineRevenue.toLocaleString('en-IN')} in progress`
          : 'All caught up',
      icon: Clock,
      tone:
        stats.pendingOrders > 0
          ? 'text-[#A0620A] bg-[#FEF5E2]'
          : 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('orders'),
    },
    {
      label: 'Completed Orders',
      value: String(stats.completedOrders),
      sub: 'Fulfilled orders',
      icon: CheckCircle2,
      tone: 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('orders'),
    },
    {
      label: 'Total Revenue',
      value: `₹${stats.totalRevenue.toLocaleString('en-IN')}`,
      sub:
        stats.estimatedCompletedProfit !== null && stats.completedOrders > 0
          ? `Est. profit ₹${stats.estimatedCompletedProfit.toLocaleString('en-IN')}`
          : 'From completed orders',
      icon: IndianRupee,
      tone: 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('reports'),
    },
    {
      label: 'Total Products',
      value: String(stats.totalProducts),
      sub: `${stats.inStockProducts} in stock`,
      icon: Package,
      tone: 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('inventory'),
    },
    {
      label: 'Low Stock Products',
      value: String(stats.lowAndOutStockCount),
      sub: `${stats.lowStockProducts} low · ${stats.outOfStockProducts} out`,
      icon: AlertTriangle,
      tone:
        stats.lowAndOutStockCount > 0
          ? 'text-[#B84A27] bg-[#FDF0EB]'
          : 'text-[#236B48] bg-[#EAF5EE]',
      onClick: () => onNavigate('restock'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Pending UPI Verification Alert Banner */}
      {awaitingUpiCount > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FCEBC8] text-[#9A5E08]">
              <Clock className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-[#6F4305]">
                {awaitingUpiCount} UPI payment{awaitingUpiCount === 1 ? '' : 's'} awaiting manual verification
              </p>
              <p className="mt-0.5 text-xs text-[#8A5A13]">
                Review submitted UTR numbers and screenshots in UPI Payments before confirming those orders.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Verify UPI Payments</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Low-stock / High-demand notification strip */}
      {(smartRestock.highDemandLowStock.length > 0 ||
        stats.lowAndOutStockCount > 0) && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FCEBC8] text-[#9A5E08]">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-[#6F4305]">
                {smartRestock.highDemandLowStock.length > 0
                  ? `${smartRestock.highDemandLowStock.length} high-demand product${smartRestock.highDemandLowStock.length > 1 ? 's are' : ' is'} running low — restock recommended`
                  : `${stats.lowAndOutStockCount} product${stats.lowAndOutStockCount > 1 ? 's need' : ' needs'} stock attention (${stats.outOfStockProducts} out of stock, ${stats.lowStockProducts} low stock)`}
              </p>
              <p className="mt-0.5 text-xs text-[#8A5A13]">
                {smartRestock.highDemandLowStock.length > 0
                  ? `Priority items: ${smartRestock.highDemandLowStock
                      .slice(0, 3)
                      .map((e) => e.nameEn)
                      .join(', ')}`
                  : 'Review minimum thresholds and receive incoming stock to prevent missed orders.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('restock')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>View Restock Alerts</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 6 Clear Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="group flex items-start justify-between rounded-2xl border border-[#ECE7DC] bg-white p-4 text-left transition-colors hover:border-[#C5DEC9] cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#5F645E]">
                  {card.label}
                </p>
                <p className="font-display mt-1.5 text-2xl font-semibold text-[#1F241F] tabular-nums">
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-[#6B7069] tabular-nums">
                  {card.sub}
                </p>
              </div>
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.tone}`}
              >
                <Icon className="h-5 w-5" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Shop Opening/Closing Timings & Live Status Control Card */}
      <form
        onSubmit={handleSubmitTimings}
        className="rounded-2xl border border-[#DCEAE1] bg-white p-5"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                liveShopStatus.isOpen
                  ? 'bg-[#EAF5EE] text-[#236B48]'
                  : 'bg-[#FDF0EB] text-[#B84A27]'
              }`}
            >
              <Clock className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#1F241F]">
                  Shop Timings &amp; Live Status
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide ${
                    liveShopStatus.isOpen
                      ? 'border-[#BCE0C9] bg-[#EAF5EE] text-[#1E5C3E]'
                      : 'border-[#F2D4C8] bg-[#FDF0EB] text-[#9E3C1D]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      liveShopStatus.isOpen
                        ? 'bg-[#236B48] animate-pulse'
                        : 'bg-[#B84A27]'
                    }`}
                  />
                  LIVE: {liveShopStatus.isOpen ? 'OPEN' : 'CLOSED'}
                </span>
                <span className="rounded-md bg-[#F6F2E9] px-2 py-0.5 text-[11px] font-medium text-[#535852]">
                  {liveShopStatus.manualStatus === 'auto'
                    ? 'Auto Schedule'
                    : liveShopStatus.manualStatus === 'open'
                      ? 'Manual Open'
                      : 'Manual Closed'}
                </span>
              </div>

              <p className="mt-1 text-xs text-[#5F645E]">
                Customer storefront cards display your timings (
                <strong className="text-[#1F241F] tabular-nums">
                  {liveShopStatus.formattedHoursEn}
                </strong>
                ) and automatically show OPEN or CLOSED in real time, or follow
                your manual override below.
              </p>

              {/* Manual / Auto Shop Status Toggle */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingShopTimings}
                  onClick={() => void handleSelectStatusMode('auto')}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    liveShopStatus.manualStatus === 'auto'
                      ? 'border-[#236B48] bg-[#EAF5EE] text-[#1E5C3E]'
                      : 'border-[#E5DFD3] bg-[#FCFBF7] text-[#4D524C] hover:border-[#236B48]/40'
                  }`}
                >
                  Auto ({liveShopStatus.scheduledOpen ? 'Currently Open' : 'Currently Closed'})
                </button>
                <button
                  type="button"
                  disabled={savingShopTimings}
                  onClick={() => void handleSelectStatusMode('open')}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    liveShopStatus.manualStatus === 'open'
                      ? 'border-[#236B48] bg-[#236B48] text-white'
                      : 'border-[#CEE6D7] bg-white text-[#1E5C3E] hover:bg-[#F4FAF6]'
                  }`}
                >
                  Open Shop Now
                </button>
                <button
                  type="button"
                  disabled={savingShopTimings}
                  onClick={() => void handleSelectStatusMode('closed')}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    liveShopStatus.manualStatus === 'closed'
                      ? 'border-[#B84A27] bg-[#B84A27] text-white'
                      : 'border-[#F2D4C8] bg-white text-[#9E3C1D] hover:bg-[#FDF0EB]'
                  }`}
                >
                  Close Shop Now
                </button>
              </div>
            </div>
          </div>

          {/* Opening & Closing Time Selectors */}
          <div className="flex flex-col gap-2.5 sm:items-end shrink-0">
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label
                  htmlFor="shop-opening-time"
                  className="block text-[11px] font-semibold text-[#535852] mb-1"
                >
                  Opening Time
                </label>
                <input
                  id="shop-opening-time"
                  type="time"
                  value={openingInput}
                  onChange={(e) => {
                    setOpeningInput(e.target.value);
                    setTimingsError(null);
                  }}
                  className="rounded-xl border border-[#DCE6DF] bg-[#FCFBF7] px-3 py-2 text-xs font-semibold text-[#1F241F] tabular-nums focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="shop-closing-time"
                  className="block text-[11px] font-semibold text-[#535852] mb-1"
                >
                  Closing Time
                </label>
                <input
                  id="shop-closing-time"
                  type="time"
                  value={closingInput}
                  onChange={(e) => {
                    setClosingInput(e.target.value);
                    setTimingsError(null);
                  }}
                  className="rounded-xl border border-[#DCE6DF] bg-[#FCFBF7] px-3 py-2 text-xs font-semibold text-[#1F241F] tabular-nums focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingShopTimings || !hasTimingChange}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {savingShopTimings ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savingShopTimings ? 'Saving...' : 'Save Timings'}</span>
              </button>
            </div>

            <p className="text-[11px] text-[#6B7069] tabular-nums">
              Selected hours: {formatTime12h(openingInput)} –{' '}
              {formatTime12h(closingInput)} · Schedule:{' '}
              {previewLiveStatus.scheduledOpen ? 'Open now' : 'Closed now'}
            </p>
          </div>
        </div>

        {timingsError && (
          <p className="mt-2.5 text-xs font-medium text-[#B84A27]">
            {timingsError}
          </p>
        )}
      </form>

      {/* Delivery Serviceability Radius Configuration Card */}
      <form
        onSubmit={handleSubmitRadius}
        className="rounded-2xl border border-[#DCEAE1] bg-white p-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF5EE] text-[#236B48]">
              <Radar className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-semibold text-[#1F241F]">
                  Delivery Serviceability Radius
                </h3>
                <span className="rounded-md bg-[#EAF5EE] px-2 py-0.5 text-[11px] font-semibold text-[#236B48] tabular-nums">
                  Active: {deliveryRadiusKm} km
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#5F645E]">
                Customers within{' '}
                <strong className="text-[#1F241F] tabular-nums">
                  {deliveryRadiusKm} km
                </strong>{' '}
                of {store.nameEn} see “Delivery Available”. Customers outside
                this range see “Outside Delivery Area” and can still order via
                Self Pickup.
              </p>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-[#6B7069] tabular-nums">
                <MapPin className="h-3 w-3 shrink-0 text-[#236B48]" />
                <span className="truncate">
                  {store.addressEn} ({store.lat.toFixed(4)}, {store.lng.toFixed(4)})
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:items-end shrink-0">
            {/* Quick Radius Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              {RADIUS_PRESETS_KM.map((preset) => {
                const isSelected = Number(radiusInput) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setRadiusInput(String(preset));
                      setRadiusError(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#236B48] bg-[#EAF5EE] text-[#236B48]'
                        : 'border-[#E5DFD3] bg-[#FCFBF7] text-[#4D524C] hover:border-[#236B48]/40'
                    }`}
                  >
                    {preset} km
                  </button>
                );
              })}
            </div>

            {/* Custom Numeric Radius Input + Save */}
            <div className="flex items-center gap-2">
              <div className="relative flex items-center">
                <input
                  type="number"
                  step="0.5"
                  min={MIN_DELIVERY_RADIUS_KM}
                  max={MAX_DELIVERY_RADIUS_KM}
                  value={radiusInput}
                  onChange={(e) => {
                    setRadiusInput(e.target.value);
                    setRadiusError(null);
                  }}
                  aria-label="Maximum delivery radius in kilometers"
                  className="w-28 rounded-xl border border-[#DCE6DF] bg-[#FCFBF7] py-2 pl-3 pr-9 text-xs font-semibold text-[#1F241F] tabular-nums focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
                <span className="pointer-events-none absolute right-3 text-[11px] font-semibold text-[#666B64]">
                  km
                </span>
              </div>

              <button
                type="submit"
                disabled={savingDeliveryRadius || !hasRadiusChange}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {savingDeliveryRadius ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savingDeliveryRadius ? 'Saving...' : 'Save Radius'}</span>
              </button>
            </div>
          </div>
        </div>

        {radiusError && (
          <p className="mt-2.5 text-xs font-medium text-[#B84A27]">
            {radiusError}
          </p>
        )}
      </form>

      {/* Main 2-Column Workspace Overview: Sales Trend + Incoming Orders */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 7-Day Revenue Trend */}
        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F241F]">
                7-Day Completed Sales
              </h3>
              <p className="text-xs text-[#666B64]">
                Daily completed order revenue at {store.nameEn}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#236B48] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Full Sales Reports</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <SalesPerformanceChart buckets={weeklySeries} height={215} compact />
        </div>

        {/* Incoming Pending Orders Queue */}
        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5 lg:col-span-5 flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F241F]">
                Active Orders Queue
              </h3>
              <p className="text-xs text-[#666B64]">
                {stats.pendingOrders} order{stats.pendingOrders === 1 ? '' : 's'} needing action
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#236B48] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Manage All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {incomingPending.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#E5DFD3] bg-[#FCFBF7] px-4 py-8 text-center">
              <CheckCircle2 className="h-7 w-7 text-[#236B48]" />
              <p className="mt-2 text-xs font-semibold text-[#1F241F]">
                No pending orders right now
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7069]">
                New customer orders placed at {store.nameEn} appear here live.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#F2EDE3]">
              {incomingPending.map((order) => {
                const isNew =
                  order.status === 'Order Placed' ||
                  order.status === 'New Order' ||
                  order.status === 'Pending';
                const isConfirmed =
                  order.status === 'Order Confirmed' ||
                  order.status === 'Accepted';
                const isPreparing =
                  order.status === 'Preparing Your Order' ||
                  order.status === 'Processing' ||
                  order.status === 'Preparing';
                const busy = updatingOrderId === order.id;
                const nextQuickStatus: OrderStatus = isConfirmed
                  ? 'Preparing Your Order'
                  : isPreparing
                    ? order.fulfilmentMode === 'self-pickup'
                      ? 'Ready for Pickup'
                      : 'Out for Delivery'
                    : 'Delivered';
                const nextQuickLabel = isConfirmed
                  ? 'Prepare'
                  : isPreparing
                    ? order.fulfilmentMode === 'self-pickup'
                      ? 'Ready'
                      : 'Dispatch'
                    : 'Delivered';
                return (
                  <li key={order.id} className="py-3 first:pt-1 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-[#1F241F] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="text-[#8A8E86]">·</span>
                          <span className="truncate text-[#4D524C]">
                            {order.customerName}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#6B7069] tabular-nums">
                          {order.items.length} item{order.items.length === 1 ? '' : 's'} ·{' '}
                          {order.status} · ₹{order.grandTotal}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {order.status === 'Awaiting Payment Verification' ||
                        order.paymentStatus === 'Awaiting Verification' ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('payments')}
                            className="rounded-lg border border-[#EED9B7] bg-[#FEF5E2] px-2.5 py-1 text-[11px] font-semibold text-[#8E5B0C] hover:bg-[#FCEAC6] cursor-pointer"
                          >
                            Verify UPI
                          </button>
                        ) : isNew ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void onAdvanceOrder(order, 'Order Confirmed')
                              }
                              className="rounded-lg bg-[#236B48] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1B5539] disabled:opacity-50 cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void onAdvanceOrder(order, 'Cancelled')
                              }
                              className="rounded-lg border border-[#F0CFC2] bg-[#FDF0EB] px-2 py-1 text-[11px] font-semibold text-[#B84A27] hover:bg-[#f9e1d8] disabled:opacity-50 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onAdvanceOrder(
                                order,
                                nextQuickStatus,
                                nextQuickStatus === 'Delivered'
                                  ? order.paymentStatus === 'Payment Verified' ||
                                    order.paymentStatus === 'Successful'
                                    ? order.paymentStatus
                                    : order.paymentMethod === 'COD' ||
                                        order.paymentMethod === 'Cash on Delivery'
                                      ? order.paymentStatus
                                      : 'Paid'
                                  : order.paymentStatus
                              )
                            }
                            className="rounded-lg border border-[#C5DEC9] bg-[#EAF5EE] px-2.5 py-1 text-[11px] font-semibold text-[#1E5C3E] hover:bg-[#dcf0e3] disabled:opacity-50 cursor-pointer"
                          >
                            {nextQuickLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom 2-Column Insights: Top Demand Products & Smart Restock Priorities */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Top Selling Products (30d Completed Orders) */}
        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F241F]">
                Top Selling Products (30 Days)
              </h3>
              <p className="text-xs text-[#666B64]">
                Calculated from actual completed orders
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('demand')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#236B48] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Demand Analytics</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {demand30d.topSelling.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E5DFD3] bg-[#FCFBF7] px-4 py-8 text-center">
              <TrendingUp className="mx-auto h-6 w-6 text-[#9EA29A]" />
              <p className="mt-2 text-xs font-semibold text-[#1F241F]">
                No completed sales yet
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7069]">
                Mark incoming orders as Completed to populate demand rankings.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#F2EDE3]">
              {demand30d.topSelling.slice(0, 5).map((item, idx) => (
                <li
                  key={item.productId}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-5 text-xs font-semibold text-[#7A7E77] tabular-nums">
                      {idx + 1}.
                    </span>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                      <ProductImage
                        src={item.image}
                        alt={item.nameEn}
                        fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#1F241F]">
                        {item.nameEn}
                      </p>
                      <p className="text-[11px] text-[#666B64] tabular-nums">
                        {item.completedOrderCount} order{item.completedOrderCount === 1 ? '' : 's'} ·{' '}
                        {item.quantitySoldLabel} · {item.demandTier}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-[#236B48] tabular-nums">
                    ₹{item.revenue.toLocaleString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Smart Restock Recommendations Preview */}
        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-[#1F241F]">
                Smart Stock Recommendations
              </h3>
              <p className="text-xs text-[#666B64]">
                Restock suggestions based on sales velocity & live stock
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('restock')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#236B48] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>All Recommendations</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {demand30d.restockCandidates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CEE6D7] bg-[#F4FAF6] px-4 py-8 text-center">
              <Sparkles className="mx-auto h-6 w-6 text-[#236B48]" />
              <p className="mt-2 text-xs font-semibold text-[#1F241F]">
                Inventory levels look well-stocked
              </p>
              <p className="mt-0.5 text-[11px] text-[#4D524C]">
                No products are currently below threshold or at risk of stockout.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#F2EDE3]">
              {demand30d.restockCandidates.slice(0, 4).map((item) => {
                const busy = restockingId === item.productId;
                return (
                  <li
                    key={item.productId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-semibold text-[#1F241F]">
                          {item.nameEn}
                        </p>
                        <span
                          className={`text-[11px] font-semibold ${
                            item.stockStatus === 'Out of Stock'
                              ? 'text-[#B84A27]'
                              : 'text-[#9A5E08]'
                          }`}
                        >
                          · {item.stockStatus}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#666B64] tabular-nums">
                        {item.recommendationAlert} (Stock: {item.currentStockLabel})
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onQuickRestock(
                          item.productId,
                          item.recommendedRestockBase
                        )
                      }
                      className="rounded-lg bg-[#EAF5EE] border border-[#C5DEC9] px-2.5 py-1.5 text-[11px] font-semibold text-[#1E5C3E] hover:bg-[#dcefe2] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                    >
                      {busy
                        ? 'Adding...'
                        : `+ Restock ${item.recommendedRestockLabel}`}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

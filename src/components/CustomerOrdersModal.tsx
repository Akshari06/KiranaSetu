import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CreditCard,
  Eye,
  MapPin,
  Package,
  PackageCheck,
  QrCode,
  ShieldCheck,
  Store,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { STORE_MAP } from '../data/stores';
import { KiranaOrder, Language, OrderStatus } from '../types';
import { ProductImage } from './ProductImage';

interface CustomerOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  user: User | null;
  orders: KiranaOrder[];
}

type CustomerOrderFilter = 'all' | 'active' | 'delivered' | 'cancelled';

type CanonicalStepKey =
  | 'awaiting_verification'
  | 'payment_verified'
  | 'confirmed'
  | 'preparing'
  | 'dispatch'
  | 'delivered'
  | 'payment_collected';

interface TimelineStep {
  key: CanonicalStepKey;
  labelEn: string;
  labelKn: string;
  icon: React.FC<{ className?: string }>;
}

function isUpiOrder(order: KiranaOrder): boolean {
  return order.paymentMethod === 'UPI';
}

function isTerminalNegative(status: OrderStatus): 'cancelled' | 'payment_rejected' | 'payment_failed' | null {
  if (status === 'Payment Rejected') return 'payment_rejected';
  if (status === 'Payment Failed') return 'payment_failed';
  if (status === 'Cancelled') return 'cancelled';
  return null;
}

function getDisplayStatusLabel(order: KiranaOrder, lang: Language): string {
  const neg = isTerminalNegative(order.status);
  if (neg === 'payment_rejected') {
    return lang === 'kn' ? 'UPI ಪಾವತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ' : 'Payment Rejected';
  }
  if (neg === 'payment_failed') {
    return lang === 'kn' ? 'UPI ಪಾವತಿ ವಿಫಲವಾಗಿದೆ' : 'Payment Failed';
  }
  if (neg === 'cancelled') {
    return lang === 'kn' ? 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ' : 'Cancelled';
  }
  if (
    order.status === 'Awaiting Payment Verification' ||
    order.status === 'Payment Pending' ||
    order.paymentStatus === 'Awaiting Verification'
  ) {
    return lang === 'kn'
      ? 'ಪಾವತಿ ಪರಿಶೀಲನೆ ಬಾಕಿಯಿದೆ'
      : 'Awaiting Payment Verification';
  }
  if (order.status === 'Payment Verified') {
    return lang === 'kn' ? 'ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ' : 'Payment Verified';
  }
  if (order.status === 'Delivered' || order.status === 'Completed') {
    if (!isUpiOrder(order) && order.paymentStatus === 'Paid') {
      return lang === 'kn'
        ? 'ವಿತರಿಸಲಾಗಿದೆ • ನಗದು ಸಂಗ್ರಹಿಸಲಾಗಿದೆ'
        : 'Delivered • Payment Collected';
    }
    return lang === 'kn' ? 'ವಿತರಿಸಲಾಗಿದೆ' : 'Delivered';
  }
  if (
    order.status === 'Ready for Pickup' ||
    order.status === 'Out for Delivery' ||
    order.status === 'Out for Shop Delivery'
  ) {
    return order.fulfilmentMode === 'self-pickup'
      ? lang === 'kn'
        ? 'ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧವಾಗಿದೆ'
        : 'Ready for Pickup'
      : lang === 'kn'
        ? 'ವಿತರಣೆಗೆ ಹೊರಟಿದೆ'
        : 'Out for Delivery';
  }
  if (
    order.status === 'Preparing Your Order' ||
    order.status === 'Preparing' ||
    order.status === 'Processing'
  ) {
    return lang === 'kn'
      ? 'ನಿಮ್ಮ ಆರ್ಡರ್ ಸಿದ್ಧಪಡಿಸಲಾಗುತ್ತಿದೆ'
      : 'Preparing Your Order';
  }
  return lang === 'kn' ? 'ಆರ್ಡರ್ ದೃಢಪಟ್ಟಿದೆ' : 'Order Confirmed';
}

function buildOrderTimeline(order: KiranaOrder): {
  steps: TimelineStep[];
  currentIdx: number;
  allCompleted: boolean;
} {
  const isPickup = order.fulfilmentMode === 'self-pickup';
  const upi = isUpiOrder(order);

  if (upi) {
    // UPI Timeline: Awaiting Payment Verification → Payment Verified → Order Confirmed → Preparing → Dispatch → Delivered
    const steps: TimelineStep[] = [
      {
        key: 'awaiting_verification',
        labelEn: 'Awaiting Payment Verification',
        labelKn: 'ಪಾವತಿ ಪರಿಶೀಲನೆ ಬಾಕಿಯಿದೆ',
        icon: Clock,
      },
      {
        key: 'payment_verified',
        labelEn: 'Payment Verified',
        labelKn: 'ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ',
        icon: ShieldCheck,
      },
      {
        key: 'confirmed',
        labelEn: 'Order Confirmed',
        labelKn: 'ಆರ್ಡರ್ ದೃಢಪಟ್ಟಿದೆ',
        icon: ClipboardCheck,
      },
      {
        key: 'preparing',
        labelEn: 'Preparing Your Order',
        labelKn: 'ಆರ್ಡರ್ ಸಿದ್ಧಪಡಿಸಲಾಗುತ್ತಿದೆ',
        icon: Package,
      },
      {
        key: 'dispatch',
        labelEn: isPickup ? 'Ready for Pickup' : 'Out for Delivery',
        labelKn: isPickup ? 'ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧ' : 'ವಿತರಣೆಗೆ ಹೊರಟಿದೆ',
        icon: isPickup ? Store : Truck,
      },
      {
        key: 'delivered',
        labelEn: 'Delivered',
        labelKn: 'ವಿತರಿಸಲಾಗಿದೆ',
        icon: CheckCircle2,
      },
    ];

    if (
      order.status === 'Awaiting Payment Verification' ||
      order.status === 'Payment Pending' ||
      order.paymentStatus === 'Awaiting Verification'
    ) {
      return { steps, currentIdx: 0, allCompleted: false };
    }
    if (order.status === 'Payment Verified') {
      return { steps, currentIdx: 1, allCompleted: false };
    }
    if (
      order.status === 'Order Confirmed' ||
      order.status === 'Accepted' ||
      order.status === 'Order Placed' ||
      order.status === 'New Order' ||
      order.status === 'Pending'
    ) {
      return { steps, currentIdx: 2, allCompleted: false };
    }
    if (
      order.status === 'Preparing Your Order' ||
      order.status === 'Preparing' ||
      order.status === 'Processing'
    ) {
      return { steps, currentIdx: 3, allCompleted: false };
    }
    if (
      order.status === 'Ready for Pickup' ||
      order.status === 'Out for Delivery' ||
      order.status === 'Out for Shop Delivery'
    ) {
      return { steps, currentIdx: 4, allCompleted: false };
    }
    return { steps, currentIdx: 5, allCompleted: true };
  }

  // COD Timeline: Order Confirmed → Preparing → Dispatch → Delivered → Payment Collected
  const steps: TimelineStep[] = [
    {
      key: 'confirmed',
      labelEn: 'Order Confirmed',
      labelKn: 'ಆರ್ಡರ್ ದೃಢಪಟ್ಟಿದೆ',
      icon: ClipboardCheck,
    },
    {
      key: 'preparing',
      labelEn: 'Preparing Your Order',
      labelKn: 'ಆರ್ಡರ್ ಸಿದ್ಧಪಡಿಸಲಾಗುತ್ತಿದೆ',
      icon: Package,
    },
    {
      key: 'dispatch',
      labelEn: isPickup ? 'Ready for Pickup' : 'Out for Delivery',
      labelKn: isPickup ? 'ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧ' : 'ವಿತರಣೆಗೆ ಹೊರಟಿದೆ',
      icon: isPickup ? Store : Truck,
    },
    {
      key: 'delivered',
      labelEn: 'Delivered',
      labelKn: 'ವಿತರಿಸಲಾಗಿದೆ',
      icon: CheckCircle2,
    },
    {
      key: 'payment_collected',
      labelEn: 'Payment Collected',
      labelKn: 'ನಗದು ಪಾವತಿ ಸಂಗ್ರಹಿಸಲಾಗಿದೆ',
      icon: Banknote,
    },
  ];

  if (
    order.status === 'Order Confirmed' ||
    order.status === 'Accepted' ||
    order.status === 'Order Placed' ||
    order.status === 'New Order' ||
    order.status === 'Pending'
  ) {
    return { steps, currentIdx: 0, allCompleted: false };
  }
  if (
    order.status === 'Preparing Your Order' ||
    order.status === 'Preparing' ||
    order.status === 'Processing'
  ) {
    return { steps, currentIdx: 1, allCompleted: false };
  }
  if (
    order.status === 'Ready for Pickup' ||
    order.status === 'Out for Delivery' ||
    order.status === 'Out for Shop Delivery'
  ) {
    return { steps, currentIdx: 2, allCompleted: false };
  }
  // Delivered / Completed
  if (order.paymentStatus === 'Paid' || order.paymentStatus === 'Successful') {
    return { steps, currentIdx: 4, allCompleted: true };
  }
  return { steps, currentIdx: 4, allCompleted: false };
}

export const CustomerOrdersModal: React.FC<CustomerOrdersModalProps> = ({
  isOpen,
  onClose,
  lang,
  user,
  orders,
}) => {
  const [filter, setFilter] = useState<CustomerOrderFilter>('all');
  const [lightboxProofUrl, setLightboxProofUrl] = useState<string | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let delivered = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (isTerminalNegative(o.status)) cancelled += 1;
      else if (o.status === 'Delivered' || o.status === 'Completed') {
        delivered += 1;
      } else {
        active += 1;
      }
    }
    return { all: orders.length, active, delivered, cancelled };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (filter === 'all') return orders;
    return orders.filter((o) => {
      const neg = isTerminalNegative(o.status);
      const deliv = o.status === 'Delivered' || o.status === 'Completed';
      if (filter === 'cancelled') return Boolean(neg);
      if (filter === 'delivered') return deliv;
      return !neg && !deliv;
    });
  }, [orders, filter]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1F241F]/25 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="My Kirana Orders & Live Order Tracking"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-xl flex-col border-l border-[#ECE7DC] bg-[#FCFBF7] shadow-[-16px_0_40px_-16px_rgba(31,36,31,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#ECE7DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EAF5EE] text-[#236B48]">
              <ClipboardList className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F241F]">
                {lang === 'kn'
                  ? 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು ಮತ್ತು ಟ್ರ್ಯಾಕಿಂಗ್'
                  : 'My Orders & Live Tracking'}
              </h2>
              <p className="text-xs text-[#646962]">
                {lang === 'kn'
                  ? 'ಅಂಗಡಿ ಮಾಲೀಕರು ನವೀಕರಿಸಿದಂತೆ ನೈಜ-ಸಮಯದ ಆರ್ಡರ್ ಸ್ಥಿತಿ'
                  : 'Live payment verification & order status synced from your Kirana shop'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close My Orders"
            className="rounded-full border border-[#ECE7DC] bg-[#FCFBF7] p-2 text-[#4E534D] hover:bg-[#F8F5EE] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Status Filter Tabs */}
        {user && orders.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#ECE7DC] bg-white px-5 py-2.5 soft-scroll">
            {(
              [
                ['all', lang === 'kn' ? 'ಎಲ್ಲಾ' : 'All', counts.all],
                ['active', lang === 'kn' ? 'ಸಕ್ರಿಯ' : 'Active', counts.active],
                [
                  'delivered',
                  lang === 'kn' ? 'ವಿತರಿಸಲಾಗಿದೆ' : 'Delivered',
                  counts.delivered,
                ],
                [
                  'cancelled',
                  lang === 'kn' ? 'ರದ್ದು / ತಿರಸ್ಕೃತ' : 'Cancelled / Rejected',
                  counts.cancelled,
                ],
              ] as const
            ).map(([key, label, count]) => {
              const isActive = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    isActive
                      ? 'border-[#236B48] bg-[#236B48] text-white'
                      : 'border-[#E5DFD3] bg-[#FAF8F3] text-[#4D524C] hover:bg-[#F1ECE2]'
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 soft-scroll">
          {!user ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#ECE7DC] bg-white px-6 py-12 text-center">
              <PackageCheck className="h-9 w-9 text-[#236B48]" />
              <h3 className="font-display mt-3 text-lg font-semibold text-[#1F241F]">
                {lang === 'kn'
                  ? 'ಆರ್ಡರ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಲು ಸೈನ್ ಇನ್ ಅಗತ್ಯವಿದೆ'
                  : 'Sign in required to track orders'}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#646962]">
                {lang === 'kn'
                  ? 'ನಿಮ್ಮ ಆರ್ಡರ್‌ಗಳ ಸ್ಥಿತಿಯನ್ನು ನೋಡಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್‌ನೊಂದಿಗೆ ಲಾಗಿನ್ ಮಾಡಿ.'
                  : 'Please sign in with your customer email and password to view live payment verification and delivery updates.'}
              </p>
            </div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#ECE7DC] bg-white px-6 py-12 text-center">
              <Store className="h-8 w-8 text-[#9EA29A]" />
              <h3 className="font-display mt-3 text-base font-semibold text-[#1F241F]">
                {lang === 'kn'
                  ? 'ಇನ್ನೂ ಯಾವುದೇ ಆರ್ಡರ್ ಇಲ್ಲ'
                  : 'No orders placed yet'}
              </h3>
              <p className="mt-1 text-xs text-[#646962]">
                {lang === 'kn'
                  ? 'ನಿಮ್ಮ ಹತ್ತಿರದ ಅಂಗಡಿಯಿಂದ ಬುಟ್ಟಿ ದೃಢೀಕರಿಸಿದಾಗ, ಲೈವ್ ಟ್ರ್ಯಾಕಿಂಗ್ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                  : 'Once you place an order at any neighborhood Kirana shop, live order tracking will appear here.'}
              </p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#ECE7DC] bg-white px-6 py-10 text-center">
              <ClipboardList className="h-8 w-8 text-[#9EA29A]" />
              <h3 className="font-display mt-3 text-sm font-semibold text-[#1F241F]">
                {lang === 'kn'
                  ? 'ಈ ವಿಭಾಗದಲ್ಲಿ ಯಾವುದೇ ಆರ್ಡರ್ ಇಲ್ಲ'
                  : 'No orders in this filter'}
              </h3>
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="mt-3 rounded-full border border-[#E5DFD3] bg-[#FAF8F3] px-3.5 py-1.5 text-xs font-semibold text-[#1F241F] hover:bg-[#EFEAE0] cursor-pointer"
              >
                {lang === 'kn' ? 'ಎಲ್ಲಾ ಆರ್ಡರ್ ನೋಡಿ' : 'Show all orders'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const store = STORE_MAP[order.storeId];
                const neg = isTerminalNegative(order.status);
                const isDelivered =
                  order.status === 'Delivered' || order.status === 'Completed';
                const isAwaitingUpi =
                  order.status === 'Awaiting Payment Verification' ||
                  order.paymentStatus === 'Awaiting Verification';
                const { steps, currentIdx, allCompleted } =
                  buildOrderTimeline(order);
                const displayStatus = getDisplayStatusLabel(order, lang);
                const utrDisplay = order.utrNumber || order.transactionId;

                return (
                  <article
                    key={order.id}
                    className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white shadow-[0_2px_10px_-6px_rgba(31,36,31,0.08)]"
                  >
                    {/* Order Store Banner */}
                    <div
                      className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EFEAE0] px-4 py-3"
                      style={{ backgroundColor: store.washHex }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-display text-sm font-bold text-[#1F241F] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="text-[#8E938B]">•</span>
                          <span className="text-sm font-semibold text-[#1F241F]">
                            {lang === 'kn' ? store.nameKn : store.nameEn}
                          </span>
                        </div>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#555A54] tabular-nums">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            {new Date(order.createdAtMs).toLocaleString(
                              'en-IN',
                              {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              }
                            )}
                          </span>
                        </p>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                          isDelivered
                            ? 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                            : neg
                              ? 'border-[#F2D4C8] bg-[#FDF0EB] text-[#B84A27]'
                              : isAwaitingUpi
                                ? 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                                : 'border-[#E5DFD3] bg-white text-[#1F241F]'
                        }`}
                      >
                        {isDelivered && (
                          <CheckCircle2 className="h-3 w-3 text-[#236B48]" />
                        )}
                        {neg && <XCircle className="h-3 w-3 text-[#B84A27]" />}
                        {isAwaitingUpi && (
                          <Clock className="h-3 w-3 text-[#8E5B0C]" />
                        )}
                        <span>{displayStatus}</span>
                      </span>
                    </div>

                    <div className="p-4 space-y-4">
                      {/* Distinct Timeline or Negative Status Banner */}
                      {neg === 'payment_rejected' ? (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3.5 py-3 text-xs text-[#8E3519]">
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A27]" />
                          <div>
                            <p className="font-semibold text-[#B84A27]">
                              {lang === 'kn'
                                ? 'UPI ಪಾವತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'
                                : 'UPI Payment Rejected'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#8E3519]">
                              {order.verificationNote ||
                                (lang === 'kn'
                                  ? 'ಅಂಗಡಿ ಮಾಲೀಕರು ಈ UTR ಪಾವತಿಯನ್ನು ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
                                  : 'The shop owner could not verify receipt of this UPI payment. No stock was deducted.')}
                            </p>
                            {order.paymentVerifiedAtMs && (
                              <p className="mt-1 text-[10px] text-[#9E4A30] tabular-nums">
                                Reviewed on{' '}
                                {new Date(
                                  order.paymentVerifiedAtMs
                                ).toLocaleString('en-IN')}
                              </p>
                            )}
                          </div>
                        </div>
                      ) : neg === 'payment_failed' ? (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3.5 py-3 text-xs text-[#8E3519]">
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A27]" />
                          <div>
                            <p className="font-semibold text-[#B84A27]">
                              {lang === 'kn'
                                ? 'UPI ಪಾವತಿ ವಿಫಲವಾಗಿದೆ'
                                : 'UPI Payment Failed'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#8E3519]">
                              {order.verificationNote ||
                                'Payment was not completed. No inventory was deducted.'}
                            </p>
                          </div>
                        </div>
                      ) : neg === 'cancelled' ? (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#F2D4C8] bg-[#FDF0EB] px-3.5 py-3 text-xs text-[#8E3519]">
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A27]" />
                          <div>
                            <p className="font-semibold text-[#B84A27]">
                              {lang === 'kn'
                                ? 'ಆರ್ಡರ್ ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ'
                                : 'Order Cancelled'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#8E3519]">
                              {order.verificationNote ||
                                (lang === 'kn'
                                  ? 'ಈ ಆರ್ಡರ್ ಅನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.'
                                  : 'This order was cancelled.')}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-[#F0EBE1] bg-[#FCFBF7] p-3.5">
                          <div className="mb-2.5 flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F241F]">
                              {isUpiOrder(order) ? (
                                <QrCode className="h-3.5 w-3.5 text-[#236B48]" />
                              ) : (
                                <Banknote className="h-3.5 w-3.5 text-[#236B48]" />
                              )}
                              <span>
                                {isUpiOrder(order)
                                  ? lang === 'kn'
                                    ? 'UPI ಆರ್ಡರ್ ಪ್ರಗತಿ'
                                    : 'UPI Order Tracking'
                                  : lang === 'kn'
                                    ? 'COD ಆರ್ಡರ್ ಪ್ರಗತಿ'
                                    : 'COD Order Tracking'}
                              </span>
                            </span>
                            <span className="text-[#666B64] tabular-nums">
                              {lang === 'kn'
                                ? `ಹಂತ ${currentIdx + 1} / ${steps.length}`
                                : `Step ${currentIdx + 1} of ${steps.length}`}
                            </span>
                          </div>

                          {isAwaitingUpi && (
                            <div className="mb-3 flex items-start gap-2 rounded-lg border border-[#EED9B7] bg-[#FEF7E8] px-3 py-2 text-[11px] text-[#7E520B]">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A4680D]" />
                              <span>
                                {lang === 'kn'
                                  ? 'ಅಂಗಡಿ ಮಾಲೀಕರು ನಿಮ್ಮ UPI UTR ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದ್ದಾರೆ. ದೃಢಪಟ್ಟ ತಕ್ಷಣ ಆರ್ಡರ್ ಸಿದ್ಧಗೊಳ್ಳುತ್ತದೆ.'
                                  : 'Shop owner is verifying your UPI UTR reference. Once verified, your order moves to Confirmed automatically.'}
                              </span>
                            </div>
                          )}

                          <ol className="space-y-2.5">
                            {steps.map((step, idx) => {
                              const isCompleted =
                                idx < currentIdx ||
                                (allCompleted && idx === currentIdx);
                              const isCurrent =
                                !allCompleted && idx === currentIdx;
                              const isLast = idx === steps.length - 1;
                              const Icon = step.icon;

                              return (
                                <li
                                  key={step.key}
                                  className="relative flex items-start gap-3"
                                >
                                  {!isLast && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute left-[11px] top-6 h-[calc(100%-6px)] w-0.5"
                                      style={{
                                        backgroundColor:
                                          idx < currentIdx
                                            ? store.accentHex
                                            : '#E6DFD1',
                                      }}
                                    />
                                  )}

                                  <span
                                    className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] transition-colors ${
                                      isCompleted
                                        ? 'border-transparent text-white'
                                        : isCurrent
                                          ? 'bg-white ring-4 ring-[#EAF5EE]'
                                          : 'border-[#DDD6C8] bg-white text-[#A3A7A0]'
                                    }`}
                                    style={
                                      isCompleted
                                        ? { backgroundColor: store.accentHex }
                                        : isCurrent
                                          ? {
                                              borderColor: store.accentHex,
                                              color: store.accentHex,
                                            }
                                          : undefined
                                    }
                                  >
                                    {isCompleted ? (
                                      <Check className="h-3.5 w-3.5" />
                                    ) : (
                                      <Icon className="h-3 w-3" />
                                    )}
                                  </span>

                                  <div className="flex flex-1 items-center justify-between gap-2 pt-0.5">
                                    <span
                                      className={`text-xs ${
                                        isCompleted || isCurrent
                                          ? 'font-semibold text-[#1F241F]'
                                          : 'font-medium text-[#8C9189]'
                                      }`}
                                    >
                                      {lang === 'kn'
                                        ? step.labelKn
                                        : step.labelEn}
                                    </span>

                                    {isCurrent && (
                                      <span
                                        className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                        style={{
                                          backgroundColor: store.washHex,
                                          color: store.accentHex,
                                        }}
                                      >
                                        {step.key === 'payment_collected'
                                          ? lang === 'kn'
                                            ? 'ನಗದು ಬಾಕಿ'
                                            : 'Cash Due'
                                          : lang === 'kn'
                                            ? 'ಪ್ರಸ್ತುತ ಹಂತ'
                                            : 'Current Stage'}
                                      </span>
                                    )}
                                    {isCompleted && isLast && (
                                      <span className="rounded-full bg-[#EAF5EE] px-2 py-0.5 text-[10px] font-bold text-[#236B48]">
                                        {lang === 'kn'
                                          ? 'ಪೂರ್ಣಗೊಂಡಿದೆ'
                                          : 'Completed'}
                                      </span>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      )}

                      {/* Ordered Products & Quantities */}
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#7A7E77]">
                          {lang === 'kn'
                            ? `ಆರ್ಡರ್ ಮಾಡಿದ ವಸ್ತುಗಳು (${order.items.length})`
                            : `Ordered Items (${order.items.length})`}
                        </p>
                        <ul className="divide-y divide-[#F4EFE6] rounded-xl border border-[#F0EBE1] bg-white px-3 text-xs">
                          {order.items.map((item) => (
                            <li
                              key={item.productId}
                              className="flex items-center justify-between gap-2.5 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                                  <ProductImage
                                    src={item.image}
                                    alt={item.nameEn}
                                    fallbackIconClassName="h-4 w-4 text-[#8E938B]"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-[#1F241F]">
                                    {lang === 'kn' ? item.nameKn : item.nameEn}
                                  </p>
                                  <p className="text-[11px] text-[#6B7069] tabular-nums">
                                    {item.quantityLabel
                                      ? item.quantityLabel
                                      : `${item.quantity} × ${item.unitEn}`}
                                  </p>
                                </div>
                              </div>
                              <span className="font-semibold text-[#1F241F] tabular-nums shrink-0">
                                ₹{item.lineTotal.toLocaleString('en-IN')}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Delivery Method & Payment Info */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-xl border border-[#F0EBE1] bg-[#FCFBF7] px-3 py-2.5 text-xs">
                          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#7A7E77]">
                            {order.fulfilmentMode === 'self-pickup' ? (
                              <Store className="h-3.5 w-3.5 text-[#236B48]" />
                            ) : (
                              <MapPin className="h-3.5 w-3.5 text-[#236B48]" />
                            )}
                            <span>
                              {order.fulfilmentMode === 'self-pickup'
                                ? lang === 'kn'
                                  ? 'ಸ್ವಯಂ ಪಿಕಪ್'
                                  : 'Self Pickup'
                                : lang === 'kn'
                                  ? 'ಅಂಗಡಿ ವಿತರಣೆ'
                                  : 'Shop Delivery'}
                            </span>
                          </p>
                          <p className="mt-1 text-[11.5px] leading-snug text-[#3C413B]">
                            {order.fulfilmentMode === 'self-pickup'
                              ? store.addressEn
                              : order.customerAddress ||
                                'Address provided at checkout'}
                          </p>
                        </div>

                        <div className="rounded-xl border border-[#F0EBE1] bg-[#FCFBF7] px-3 py-2.5 text-xs">
                          <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#7A7E77]">
                            <CreditCard className="h-3.5 w-3.5 text-[#236B48]" />
                            <span>
                              {lang === 'kn' ? 'ಪಾವತಿ ವಿವರ' : 'Payment Details'}
                            </span>
                          </p>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <span className="font-medium text-[#1F241F]">
                              {order.paymentMethod === 'COD'
                                ? 'Cash on Delivery (COD)'
                                : order.paymentMethod}
                              {order.paymentChannel
                                ? ` · ${order.paymentChannel}`
                                : ''}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                order.paymentStatus === 'Paid' ||
                                order.paymentStatus === 'Successful' ||
                                order.paymentStatus === 'Payment Verified'
                                  ? 'bg-[#EAF5EE] text-[#1E5C3E]'
                                  : order.paymentStatus === 'Failed' ||
                                      order.paymentStatus === 'Cancelled' ||
                                      order.paymentStatus === 'Payment Rejected'
                                    ? 'bg-[#FDF0EB] text-[#B84A27]'
                                    : 'bg-[#FEF5E2] text-[#8E5B0C]'
                              }`}
                            >
                              {order.paymentStatus}
                            </span>
                          </div>
                          {utrDisplay && (
                            <p className="mt-1 truncate font-mono text-[10.5px] text-[#555A54]">
                              UTR: {utrDisplay}
                            </p>
                          )}
                          {order.merchantUpiId && (
                            <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#6B7069]">
                              Paid To: {order.merchantUpiId}
                            </p>
                          )}
                          {order.paymentScreenshotUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxProofUrl(order.paymentScreenshotUrl!)
                              }
                              className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-[#CEE6D7] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#236B48] hover:bg-[#EAF5EE] cursor-pointer"
                            >
                              <Eye className="h-3 w-3" />
                              <span>
                                {lang === 'kn'
                                  ? 'ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ನೋಡಿ'
                                  : 'View Uploaded Proof'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Price Breakdown & Grand Total */}
                      <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F3] px-3.5 py-2.5 text-xs tabular-nums">
                        <div className="flex items-center justify-between text-[#5F645E]">
                          <span>{lang === 'kn' ? 'ಉಪ-ಒಟ್ಟು' : 'Subtotal'}</span>
                          <span>₹{order.subtotal.toLocaleString('en-IN')}</span>
                        </div>
                        {order.discount > 0 && (
                          <div className="mt-1 flex items-center justify-between text-[#236B48]">
                            <span>{lang === 'kn' ? 'ರಿಯಾಯಿತಿ' : 'Discount'}</span>
                            <span>−₹{order.discount.toLocaleString('en-IN')}</span>
                          </div>
                        )}
                        <div className="mt-1 flex items-center justify-between text-[#5F645E]">
                          <span>
                            {lang === 'kn' ? 'ವಿತರಣಾ ಶುಲ್ಕ' : 'Delivery Fee'}
                          </span>
                          <span>
                            {order.deliveryFee > 0
                              ? `₹${order.deliveryFee.toLocaleString('en-IN')}`
                              : lang === 'kn'
                                ? 'ಉಚಿತ'
                                : 'Free'}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between border-t border-[#E6DFD1] pt-2 text-sm font-bold text-[#1F241F]">
                          <span>
                            {lang === 'kn' ? 'ಒಟ್ಟು ಮೊತ್ತ' : 'Total Amount'}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {isDelivered && (
                              <CheckCircle2 className="h-4 w-4 text-[#236B48]" />
                            )}
                            ₹{order.grandTotal.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Customer Screenshot Lightbox */}
      {lightboxProofUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#1F241F]/65 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxProofUrl(null);
          }}
        >
          <div
            className="max-h-[88vh] w-full max-w-md overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#ECE7DC] px-4 py-3">
              <span className="text-xs font-bold text-[#1F241F]">
                {lang === 'kn'
                  ? 'ನಿಮ್ಮ ಪಾವತಿ ಸ್ಕ್ರೀನ್‌ಶಾಟ್'
                  : 'Uploaded Payment Screenshot'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxProofUrl(null)}
                className="rounded-full border border-[#ECE7DC] p-1 text-[#4D524C] hover:bg-[#F8F5EE] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-[#FCFBF7] p-4 flex items-center justify-center">
              <img
                src={lightboxProofUrl}
                alt="Uploaded UPI Payment Proof"
                className="max-h-[68vh] w-auto rounded-lg border border-[#ECE7DC] bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

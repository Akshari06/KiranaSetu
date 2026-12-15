import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Check,
  ClipboardList,
  Clock,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import { StoreInfo } from '../../data/stores';
import {
  KiranaOrder,
  OrderStatus,
  PaymentStatus,
} from '../../types';

type OrderFilterTab =
  | 'all'
  | 'placed'
  | 'confirmed'
  | 'preparing'
  | 'delivered'
  | 'cancelled';

interface OwnerOrdersTabProps {
  ownedStore: StoreInfo;
  shopOrders: KiranaOrder[];
  updatingOrderId: string | null;
  onAdvanceOrder: (
    order: KiranaOrder,
    nextStatus: OrderStatus,
    nextPaymentStatus?: PaymentStatus
  ) => Promise<void>;
  onOpenUpiPayments?: () => void;
  onMarkCodCashCollected?: (order: KiranaOrder) => Promise<void>;
}

const OWNER_STATUS_OPTIONS: OrderStatus[] = [
  'Order Placed',
  'Order Confirmed',
  'Preparing Your Order',
  'Ready for Pickup',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

function normalizeOwnerSelectStatus(status: OrderStatus): OrderStatus {
  switch (status) {
    case 'New Order':
    case 'Pending':
      return 'Order Placed';
    case 'Accepted':
      return 'Order Confirmed';
    case 'Processing':
    case 'Preparing':
      return 'Preparing Your Order';
    case 'Out for Shop Delivery':
      return 'Out for Delivery';
    case 'Completed':
      return 'Delivered';
    default:
      return status;
  }
}

function getStatusBucket(status: OrderStatus): Exclude<OrderFilterTab, 'all'> {
  const normalized = normalizeOwnerSelectStatus(status);
  if (
    normalized === 'Order Placed' ||
    normalized === 'Payment Pending' ||
    normalized === 'Awaiting Payment Verification'
  ) {
    return 'placed';
  }
  if (normalized === 'Order Confirmed' || normalized === 'Payment Verified') {
    return 'confirmed';
  }
  if (
    normalized === 'Preparing Your Order' ||
    normalized === 'Ready for Pickup' ||
    normalized === 'Out for Delivery'
  ) {
    return 'preparing';
  }
  if (normalized === 'Delivered') return 'delivered';
  return 'cancelled';
}

function getStatusBadgeClasses(status: OrderStatus): string {
  const normalized = normalizeOwnerSelectStatus(status);
  switch (normalized) {
    case 'Delivered':
      return 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]';
    case 'Cancelled':
    case 'Payment Failed':
    case 'Payment Rejected':
      return 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]';
    case 'Order Confirmed':
    case 'Payment Verified':
      return 'border-[#CBE2D4] bg-[#F2FAF5] text-[#236B48]';
    case 'Preparing Your Order':
    case 'Ready for Pickup':
    case 'Out for Delivery':
      return 'border-[#CFDDF6] bg-[#EEF3FC] text-[#264B8A]';
    default:
      return 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]';
  }
}

function getNextOrderAction(
  order: KiranaOrder
): { label: string; nextStatus: OrderStatus } | null {
  const normalized = normalizeOwnerSelectStatus(order.status);
  switch (normalized) {
    case 'Awaiting Payment Verification':
    case 'Payment Pending':
    case 'Payment Failed':
    case 'Payment Rejected':
      return null;
    case 'Order Placed':
      return { label: 'Confirm Order', nextStatus: 'Order Confirmed' };
    case 'Order Confirmed':
    case 'Payment Verified':
      return { label: 'Start Preparing', nextStatus: 'Preparing Your Order' };
    case 'Preparing Your Order':
      return order.fulfilmentMode === 'self-pickup'
        ? { label: 'Ready for Pickup', nextStatus: 'Ready for Pickup' }
        : { label: 'Out for Delivery', nextStatus: 'Out for Delivery' };
    case 'Ready for Pickup':
    case 'Out for Delivery':
      return { label: 'Mark Delivered', nextStatus: 'Delivered' };
    default:
      return null;
  }
}

export const OwnerOrdersTab: React.FC<OwnerOrdersTabProps> = ({
  ownedStore,
  shopOrders,
  updatingOrderId,
  onAdvanceOrder,
  onOpenUpiPayments,
  onMarkCodCashCollected,
}) => {
  const [statusFilter, setStatusFilter] = useState<OrderFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const counts = useMemo(() => {
    const c = {
      all: shopOrders.length,
      placed: 0,
      confirmed: 0,
      preparing: 0,
      delivered: 0,
      cancelled: 0,
    };
    for (const o of shopOrders) {
      c[getStatusBucket(o.status)] += 1;
    }
    return c;
  }, [shopOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shopOrders.filter((order) => {
      if (statusFilter !== 'all' && getStatusBucket(order.status) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerPhone.toLowerCase().includes(q) ||
        order.items.some((i) => i.nameEn.toLowerCase().includes(q))
      );
    });
  }, [shopOrders, statusFilter, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="font-display text-base font-semibold text-[#1F241F]">
            Order Management — {ownedStore.nameEn}
          </h3>
          <p className="text-xs text-[#666B64]">
            Update order progress from Order Placed through Confirmed, Preparing,
            Ready / Out for Delivery, and Delivered. Customer tracking updates live.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7E77]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search order #, customer, item..."
            className="w-full rounded-xl border border-[#E5DFD3] bg-white py-2 pl-9 pr-3 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
          />
        </div>
      </div>

      {/* Status Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 soft-scroll">
        {(
          [
            ['all', 'All', counts.all],
            ['placed', 'Order Placed', counts.placed],
            ['confirmed', 'Confirmed', counts.confirmed],
            ['preparing', 'Preparing / Dispatch', counts.preparing],
            ['delivered', 'Delivered', counts.delivered],
            ['cancelled', 'Cancelled', counts.cancelled],
          ] as const
        ).map(([val, label, count]) => {
          const active = statusFilter === val;
          return (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                active
                  ? 'border-[#236B48] bg-[#236B48] text-white'
                  : 'border-[#E5DFD3] bg-white text-[#4D524C] hover:bg-[#F8F5EE]'
              }`}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-[#ECE7DC] bg-white px-6 py-12 text-center">
          <ClipboardList className="mx-auto h-8 w-8 text-[#9EA29A]" />
          <h4 className="font-display mt-3 text-base font-semibold text-[#1F241F]">
            No orders match this filter
          </h4>
          <p className="mt-1 text-xs text-[#646962]">
            Incoming customer orders for {ownedStore.nameEn} will appear here in
            real time.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const normalizedStatus = normalizeOwnerSelectStatus(order.status);
            const nextAct = getNextOrderAction(order);
            const isIncoming = normalizedStatus === 'Order Placed';
            const isAwaitingUpiVerification =
              normalizedStatus === 'Awaiting Payment Verification' ||
              order.paymentStatus === 'Awaiting Verification';
            const isUnpaidLegacyUpi =
              normalizedStatus === 'Payment Pending' ||
              normalizedStatus === 'Payment Failed';
            const isCod =
              order.paymentMethod === 'COD' ||
              order.paymentMethod === 'Cash on Delivery';
            const isPaidOrVerified =
              order.paymentStatus === 'Paid' ||
              order.paymentStatus === 'Successful' ||
              order.paymentStatus === 'Payment Verified';
            const isTerminal =
              normalizedStatus === 'Delivered' ||
              normalizedStatus === 'Cancelled' ||
              normalizedStatus === 'Payment Rejected';
            const canCollectDeliveredCod =
              normalizedStatus === 'Delivered' &&
              isCod &&
              order.paymentStatus === 'Pending';
            const busy = updatingOrderId === order.id;

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-[#ECE7DC] bg-white p-4 space-y-3"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#F2EDE3] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#1F241F] tabular-nums">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getStatusBadgeClasses(order.status)}`}
                      >
                        {normalizedStatus}
                      </span>
                      <span className="text-xs text-[#666B64]">
                        ·{' '}
                        {order.fulfilmentMode === 'self-pickup'
                          ? 'Self Pickup'
                          : 'Shop Delivery'}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#666B64] tabular-nums">
                      <Clock className="h-3 w-3" />
                      <span>{new Date(order.createdAtMs).toLocaleString('en-IN')}</span>
                    </p>
                  </div>

                  <div className="text-right tabular-nums">
                    <p className="text-base font-bold text-[#1F241F]">
                      ₹{order.grandTotal.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[11px] text-[#646962]">
                      {order.paymentMethod === 'COD'
                        ? 'Cash on Delivery (COD)'
                        : order.paymentMethod}
                      {order.paymentChannel ? ` (${order.paymentChannel})` : ''} ·{' '}
                      <span
                        className={
                          isPaidOrVerified
                            ? 'font-semibold text-[#236B48]'
                            : order.paymentStatus === 'Failed' ||
                                order.paymentStatus === 'Cancelled' ||
                                order.paymentStatus === 'Payment Rejected'
                              ? 'font-semibold text-[#B84A27]'
                              : 'font-semibold text-[#A0620A]'
                        }
                      >
                        {order.paymentStatus}
                      </span>
                    </p>
                    {(order.utrNumber || order.transactionId) && (
                      <p className="mt-0.5 font-mono text-[10px] text-[#5F645E]">
                        UTR: {order.utrNumber || order.transactionId}
                        {order.paymentScreenshotUrl ? ' · Proof attached' : ''}
                      </p>
                    )}
                  </div>
                </div>

                {/* Customer Info */}
                <div className="rounded-xl border border-[#F2EDE3] bg-[#FCFBF7] px-3.5 py-2 text-xs text-[#3C413B]">
                  <span className="font-semibold text-[#1F241F]">
                    {order.customerName}
                  </span>{' '}
                  · <span className="tabular-nums">{order.customerPhone}</span>
                  {order.customerEmail && (
                    <span className="ml-2 text-[11px] text-[#5F645E]">
                      ({order.customerEmail})
                    </span>
                  )}
                  {order.fulfilmentMode === 'shop-delivery' &&
                    order.customerAddress && (
                      <span className="mt-0.5 block text-[11px] text-[#646962]">
                        Delivery Address: {order.customerAddress}
                      </span>
                    )}
                </div>

                {/* Ordered Products Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#F2EDE3] text-[11px] text-[#6B7069]">
                        <th className="py-1.5 text-left font-medium">Product</th>
                        <th className="py-1.5 text-right font-medium">Qty</th>
                        <th className="py-1.5 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F6F3EC]">
                      {order.items.map((item) => (
                        <tr key={item.productId}>
                          <td className="py-1.5 font-medium text-[#1F241F]">
                            {item.nameEn}
                          </td>
                          <td className="py-1.5 text-right text-[#5F645E] tabular-nums">
                            {item.quantityLabel || `${item.quantity} units`}
                          </td>
                          <td className="py-1.5 text-right font-semibold text-[#1F241F] tabular-nums">
                            ₹{item.lineTotal.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals breakdown */}
                <div className="flex flex-wrap items-center justify-end gap-4 border-t border-[#F6F3EC] pt-2 text-[11px] text-[#646962] tabular-nums">
                  <span>Subtotal: ₹{order.subtotal}</span>
                  {order.discount > 0 && (
                    <span className="text-[#236B48]">
                      Discount: −₹{order.discount}
                    </span>
                  )}
                  {order.deliveryFee > 0 && (
                    <span>Delivery: ₹{order.deliveryFee}</span>
                  )}
                  <span className="font-semibold text-[#1F241F]">
                    Grand Total: ₹{order.grandTotal}
                  </span>
                </div>

                {/* Order Actions */}
                {(!isTerminal || canCollectDeliveredCod) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EDE3] pt-3">
                    {canCollectDeliveredCod ? (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#8E5B0C]">
                          Order delivered — Cash on Delivery payment still marked Pending.
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void (onMarkCodCashCollected
                              ? onMarkCodCashCollected(order)
                              : onAdvanceOrder(order, 'Delivered', 'Paid'))
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539] disabled:opacity-50 cursor-pointer"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          <span>
                            {busy ? 'Updating...' : 'Mark Cash Collected (Paid)'}
                          </span>
                        </button>
                      </div>
                    ) : isAwaitingUpiVerification ? (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#8E5B0C]">
                          UPI QR payment submitted (UTR:{' '}
                          <strong className="font-mono">
                            {order.utrNumber || order.transactionId || '—'}
                          </strong>
                          ) — verify receipt in UPI Payments before packing.
                        </span>
                        {onOpenUpiPayments && (
                          <button
                            type="button"
                            onClick={onOpenUpiPayments}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#236B48] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539] cursor-pointer"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>Open UPI Verification</span>
                          </button>
                        )}
                      </div>
                    ) : isUnpaidLegacyUpi ? (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#8E5B0C]">
                          {normalizedStatus === 'Payment Failed'
                            ? 'UPI payment failed — no stock was deducted.'
                            : 'Unpaid UPI attempt — no stock was deducted.'}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onAdvanceOrder(order, 'Cancelled')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#F0CFC2] bg-[#FDF0EB] px-3 py-1.5 text-[11px] font-semibold text-[#B84A27] hover:bg-[#f9e1d8] disabled:opacity-50 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Dismiss Unpaid Order</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          {isCod && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void onAdvanceOrder(
                                  order,
                                  normalizedStatus,
                                  order.paymentStatus === 'Paid' ? 'Pending' : 'Paid'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#F8F5EE] px-3 py-1.5 text-[11px] font-semibold text-[#3C413B] hover:bg-[#EFEAE0] cursor-pointer"
                            >
                              <Banknote className="h-3.5 w-3.5 text-[#236B48]" />
                              <span>
                                {order.paymentStatus === 'Paid'
                                  ? 'Mark Cash Pending'
                                  : 'Mark Cash Collected (Paid)'}
                              </span>
                            </button>
                          )}

                          {/* Direct Status Selector */}
                          <select
                            value={normalizedStatus}
                            disabled={busy}
                            aria-label={`Change status for ${order.orderNumber}`}
                            onChange={(e) => {
                              const target = e.target.value as OrderStatus;
                              if (target === order.status) return;
                              void onAdvanceOrder(
                                order,
                                target,
                                order.paymentStatus
                              );
                            }}
                            className="rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1F241F] focus:border-[#236B48] focus:outline-none cursor-pointer"
                          >
                            {OWNER_STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                Status: {st}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onAdvanceOrder(order, 'Cancelled')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#F0CFC2] bg-[#FDF0EB] px-3 py-1.5 text-[11px] font-semibold text-[#B84A27] hover:bg-[#f9e1d8] disabled:opacity-50 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>{isIncoming ? 'Reject Order' : 'Cancel'}</span>
                          </button>

                          {nextAct && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void onAdvanceOrder(
                                  order,
                                  nextAct.nextStatus,
                                  order.paymentStatus
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#236B48] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539] disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>{busy ? 'Updating...' : nextAct.label}</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

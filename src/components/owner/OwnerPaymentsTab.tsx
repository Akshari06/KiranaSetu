import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Image as ImageIcon,
  Loader2,
  QrCode,
  Save,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { StoreInfo } from '../../data/stores';
import {
  buildMerchantUpiQrUri,
  generateUpiQrDataUrl,
  isValidMerchantUpiId,
} from '../../services/upiPayments';
import { KiranaOrder } from '../../types';

type UpiFilterTab = 'awaiting' | 'verified' | 'rejected' | 'all';

interface OwnerPaymentsTabProps {
  ownedStore: StoreInfo;
  merchantUpiId?: string;
  merchantUpiName?: string;
  shopOrders: KiranaOrder[];
  savingMerchantUpi: boolean;
  processingOrderId: string | null;
  onSaveMerchantUpi: (upiId: string, merchantName: string) => Promise<void>;
  onVerifyUpiPayment: (order: KiranaOrder, note: string) => Promise<void>;
  onRejectUpiPayment: (order: KiranaOrder, reason: string) => Promise<void>;
}

export const OwnerPaymentsTab: React.FC<OwnerPaymentsTabProps> = ({
  ownedStore,
  merchantUpiId = '',
  merchantUpiName = '',
  shopOrders,
  savingMerchantUpi,
  processingOrderId,
  onSaveMerchantUpi,
  onVerifyUpiPayment,
  onRejectUpiPayment,
}) => {
  // Merchant UPI Config form state
  const [upiIdInput, setUpiIdInput] = useState(merchantUpiId);
  const [upiNameInput, setUpiNameInput] = useState(
    merchantUpiName || ownedStore.nameEn
  );
  const [upiConfigError, setUpiConfigError] = useState<string | null>(null);
  const [previewQrUrl, setPreviewQrUrl] = useState<string | null>(null);

  // Queue filter, search, per-order note & proof lightbox
  const [activeTab, setActiveTab] = useState<UpiFilterTab>('awaiting');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteByOrder, setNoteByOrder] = useState<Record<string, string>>({});
  const [copiedUtrId, setCopiedUtrId] = useState<string | null>(null);
  const [lightboxProof, setLightboxProof] = useState<{
    url: string;
    orderNumber: string;
    utr: string;
    amount: number;
  } | null>(null);

  useEffect(() => {
    setUpiIdInput(merchantUpiId);
    setUpiNameInput(merchantUpiName || ownedStore.nameEn);
  }, [merchantUpiId, merchantUpiName, ownedStore.nameEn]);

  const trimmedUpiId = upiIdInput.trim();
  const trimmedUpiName = (upiNameInput.trim() || ownedStore.nameEn).slice(0, 80);
  const isUpiValid = isValidMerchantUpiId(trimmedUpiId);
  const hasConfigChanged =
    trimmedUpiId !== merchantUpiId.trim() ||
    trimmedUpiName !== (merchantUpiName.trim() || ownedStore.nameEn);

  // Live open-amount merchant QR preview whenever owner types a valid UPI ID (no fixed amount)
  useEffect(() => {
    if (!isUpiValid) {
      setPreviewQrUrl(null);
      return;
    }
    let cancelled = false;
    try {
      const merchantQrUri = buildMerchantUpiQrUri({
        merchantUpiId: trimmedUpiId,
        merchantName: trimmedUpiName,
      });
      generateUpiQrDataUrl(merchantQrUri)
        .then((url) => {
          if (!cancelled) setPreviewQrUrl(url);
        })
        .catch(() => {
          if (!cancelled) setPreviewQrUrl(null);
        });
    } catch {
      setPreviewQrUrl(null);
    }
    return () => {
      cancelled = true;
    };
  }, [isUpiValid, trimmedUpiId, trimmedUpiName]);

  const handleSubmitMerchantUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidMerchantUpiId(trimmedUpiId)) {
      setUpiConfigError(
        'Enter a valid UPI ID (e.g. yourshop@okaxis, store@ybl, merchant@upi).'
      );
      return;
    }
    setUpiConfigError(null);
    await onSaveMerchantUpi(trimmedUpiId, trimmedUpiName);
  };

  // All UPI orders for this shop
  const upiOrders = useMemo(
    () => shopOrders.filter((o) => o.paymentMethod === 'UPI'),
    [shopOrders]
  );

  const metrics = useMemo(() => {
    let awaitingCount = 0;
    let awaitingAmount = 0;
    let verifiedCount = 0;
    let verifiedAmount = 0;
    let rejectedCount = 0;

    for (const o of upiOrders) {
      if (
        o.paymentStatus === 'Awaiting Verification' ||
        o.status === 'Awaiting Payment Verification'
      ) {
        awaitingCount += 1;
        awaitingAmount += o.grandTotal;
      } else if (
        o.paymentStatus === 'Payment Verified' ||
        o.paymentStatus === 'Paid' ||
        o.paymentStatus === 'Successful'
      ) {
        verifiedCount += 1;
        verifiedAmount += o.grandTotal;
      } else if (
        o.paymentStatus === 'Payment Rejected' ||
        o.status === 'Payment Rejected' ||
        o.paymentStatus === 'Failed'
      ) {
        rejectedCount += 1;
      }
    }

    return {
      awaitingCount,
      awaitingAmount: Math.round(awaitingAmount * 100) / 100,
      verifiedCount,
      verifiedAmount: Math.round(verifiedAmount * 100) / 100,
      rejectedCount,
      totalCount: upiOrders.length,
    };
  }, [upiOrders]);

  const filteredUpiOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return upiOrders.filter((o) => {
      const isAwaiting =
        o.paymentStatus === 'Awaiting Verification' ||
        o.status === 'Awaiting Payment Verification';
      const isVerified =
        o.paymentStatus === 'Payment Verified' ||
        o.paymentStatus === 'Paid' ||
        o.paymentStatus === 'Successful';
      const isRejected =
        o.paymentStatus === 'Payment Rejected' ||
        o.status === 'Payment Rejected' ||
        o.paymentStatus === 'Failed';

      if (activeTab === 'awaiting' && !isAwaiting) return false;
      if (activeTab === 'verified' && !isVerified) return false;
      if (activeTab === 'rejected' && !isRejected) return false;

      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.utrNumber ?? o.transactionId ?? '').toLowerCase().includes(q)
      );
    });
  }, [upiOrders, activeTab, searchQuery]);

  const handleCopyUtr = (orderId: string, utr: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(utr);
    setCopiedUtrId(orderId);
    setTimeout(() => setCopiedUtrId(null), 1800);
  };

  return (
    <div className="space-y-6">
      {/* 1. Merchant UPI QR Configuration Card */}
      <form
        onSubmit={handleSubmitMerchantUpi}
        className="rounded-2xl border border-[#DCEAE1] bg-white p-5"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex-1 space-y-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF5EE] text-[#236B48]">
                <QrCode className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-base font-semibold text-[#1F241F]">
                    Merchant UPI QR Settings — {ownedStore.nameEn}
                  </h3>
                  {isValidMerchantUpiId(merchantUpiId) ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF5EE] px-2 py-0.5 text-[11px] font-semibold text-[#236B48]">
                      <CheckCircle2 className="h-3 w-3" />
                      UPI QR Active
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF5E2] px-2 py-0.5 text-[11px] font-semibold text-[#8E5B0C]">
                      <AlertTriangle className="h-3 w-3" />
                      Setup Required
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#5F645E]">
                  Configure your shop’s real UPI ID (VPA) and display name.
                  Customers checking out at {ownedStore.nameEn} will scan a
                  dynamic QR code generated with the exact order amount and
                  unique reference number.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="owner-merchant-upi-id"
                  className="mb-1 block text-xs font-semibold text-[#3C413B]"
                >
                  Merchant UPI ID (VPA) *
                </label>
                <input
                  id="owner-merchant-upi-id"
                  type="text"
                  value={upiIdInput}
                  onChange={(e) => {
                    setUpiIdInput(e.target.value);
                    setUpiConfigError(null);
                  }}
                  placeholder="e.g. malgudiangadi@okaxis or shop@ybl"
                  maxLength={100}
                  className="w-full rounded-xl border border-[#DCE6DF] bg-[#FCFBF7] px-3 py-2 font-mono text-xs text-[#1F241F] focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="owner-merchant-upi-name"
                  className="mb-1 block text-xs font-semibold text-[#3C413B]"
                >
                  Merchant Display Name (shown in UPI app)
                </label>
                <input
                  id="owner-merchant-upi-name"
                  type="text"
                  value={upiNameInput}
                  onChange={(e) => {
                    setUpiNameInput(e.target.value);
                    setUpiConfigError(null);
                  }}
                  placeholder={ownedStore.nameEn}
                  maxLength={80}
                  className="w-full rounded-xl border border-[#DCE6DF] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {upiConfigError && (
              <p className="text-xs font-medium text-[#B84A27]">
                {upiConfigError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={savingMerchantUpi || !isUpiValid || !hasConfigChanged}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {savingMerchantUpi ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>
                  {savingMerchantUpi
                    ? 'Saving UPI Settings...'
                    : 'Save Merchant UPI ID'}
                </span>
              </button>
              <span className="text-[11px] text-[#6B7069]">
                Works with Google Pay, PhonePe, Paytm, BHIM UPI & all NPCI apps.
              </span>
            </div>
          </div>

          {/* Live Dynamic Sample QR Preview */}
          <div className="flex shrink-0 flex-col items-center rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] p-3 text-center lg:w-48">
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5F645E]">
              Live QR Preview
            </p>
            <div className="mt-2 flex h-32 w-32 items-center justify-center rounded-lg border border-[#ECE7DC] bg-white p-1.5">
              {previewQrUrl ? (
                <img
                  src={previewQrUrl}
                  alt="Merchant UPI QR Preview"
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center text-[10px] text-[#8C9189]">
                  <QrCode className="h-7 w-7 mb-1 opacity-50" />
                  <span>Enter valid UPI ID</span>
                </div>
              )}
            </div>
            <p className="mt-1.5 max-w-full truncate font-mono text-[10px] text-[#4D524C]">
              {isUpiValid ? trimmedUpiId : 'Not configured'}
            </p>
            <p className="mt-0.5 text-[9.5px] leading-tight text-[#757A73]">
              Checkout QRs encode exact bill total
            </p>
          </div>
        </div>
      </form>

      {/* 2. UPI Verification Summary Metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8A5A13]">
              Awaiting Verification
            </span>
            <Clock className="h-4 w-4 text-[#A4680D]" />
          </div>
          <p className="font-display mt-1 text-2xl font-semibold text-[#1F241F] tabular-nums">
            {metrics.awaitingCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#7E520B] tabular-nums">
            ₹{metrics.awaitingAmount.toLocaleString('en-IN')} pending manual check
          </p>
        </div>

        <div className="rounded-2xl border border-[#CEE6D7] bg-[#F4FAF6] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1E5C3E]">
              Verified UPI Payments
            </span>
            <ShieldCheck className="h-4 w-4 text-[#236B48]" />
          </div>
          <p className="font-display mt-1 text-2xl font-semibold text-[#1F241F] tabular-nums">
            {metrics.verifiedCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#236B48] tabular-nums">
            ₹{metrics.verifiedAmount.toLocaleString('en-IN')} confirmed received
          </p>
        </div>

        <div className="rounded-2xl border border-[#F2D4C8] bg-[#FDF5F2] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#9E3C1D]">
              Rejected UPI Requests
            </span>
            <XCircle className="h-4 w-4 text-[#B84A27]" />
          </div>
          <p className="font-display mt-1 text-2xl font-semibold text-[#1F241F] tabular-nums">
            {metrics.rejectedCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#8E3519]">
            Unmatched or unreceived payments
          </p>
        </div>
      </div>

      {/* 3. UPI Payment Verification Queue */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-[#1F241F]">
              UPI Payment Verification Queue
            </h3>
            <p className="text-xs text-[#666B64]">
              Match each customer’s UTR reference and optional screenshot
              against your UPI app / bank statement before verifying.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search UTR, order #, customer..."
              className="w-full rounded-xl border border-[#E5DFD3] bg-white py-2 pl-9 pr-3 text-xs text-[#1F241F] focus:border-[#236B48] focus:outline-none"
            />
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 soft-scroll">
          {(
            [
              ['awaiting', 'Awaiting Verification', metrics.awaitingCount],
              ['verified', 'Verified', metrics.verifiedCount],
              ['rejected', 'Rejected', metrics.rejectedCount],
              ['all', 'All UPI', metrics.totalCount],
            ] as const
          ).map(([tab, label, count]) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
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

        {filteredUpiOrders.length === 0 ? (
          <div className="rounded-2xl border border-[#ECE7DC] bg-white px-6 py-12 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-[#9EA29A]" />
            <h4 className="font-display mt-3 text-base font-semibold text-[#1F241F]">
              {activeTab === 'awaiting'
                ? 'No UPI payments awaiting verification'
                : 'No UPI payment records in this view'}
            </h4>
            <p className="mt-1 text-xs text-[#646962]">
              Customer UPI QR submissions with UTR reference numbers appear here
              in real time.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredUpiOrders.map((order) => {
              const isAwaiting =
                order.paymentStatus === 'Awaiting Verification' ||
                order.status === 'Awaiting Payment Verification';
              const isVerified =
                order.paymentStatus === 'Payment Verified' ||
                order.paymentStatus === 'Paid' ||
                order.paymentStatus === 'Successful';
              const isRejected =
                order.paymentStatus === 'Payment Rejected' ||
                order.status === 'Payment Rejected';
              const utrValue = order.utrNumber || order.transactionId || '—';
              const busy = processingOrderId === order.id;
              const noteDraft = noteByOrder[order.id] ?? '';

              return (
                <div
                  key={order.id}
                  className={`rounded-2xl border bg-white p-4 space-y-3 ${
                    isAwaiting
                      ? 'border-[#EED9B7]'
                      : isVerified
                        ? 'border-[#CEE6D7]'
                        : 'border-[#F2D4C8]'
                  }`}
                >
                  {/* Top Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F2EDE3] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-[#1F241F] tabular-nums">
                          {order.orderNumber}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            isVerified
                              ? 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                              : isRejected
                                ? 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]'
                                : 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                          }`}
                        >
                          {order.paymentStatus}
                        </span>
                        {order.paymentChannel && (
                          <span className="rounded-md bg-[#F8F5EE] px-2 py-0.5 text-[10.5px] font-medium text-[#535852]">
                            {order.paymentChannel}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#666B64] tabular-nums">
                        <Clock className="h-3 w-3" />
                        <span>
                          {new Date(order.createdAtMs).toLocaleString('en-IN')}
                        </span>
                      </p>
                    </div>

                    <div className="text-right tabular-nums">
                      <p className="text-lg font-bold text-[#1F241F]">
                        ₹{order.grandTotal.toLocaleString('en-IN')}
                      </p>
                      <p className="text-[11px] text-[#646962]">
                        Order Status: <strong>{order.status}</strong>
                      </p>
                    </div>
                  </div>

                  {/* UTR + Screenshot + Customer Details Grid */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    {/* Customer & Items Info */}
                    <div className="rounded-xl border border-[#F2EDE3] bg-[#FCFBF7] p-3 text-xs md:col-span-5 space-y-1.5">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#757A73]">
                        Customer Details
                      </p>
                      <p className="font-semibold text-[#1F241F]">
                        {order.customerName} ·{' '}
                        <span className="tabular-nums">{order.customerPhone}</span>
                      </p>
                      <p className="text-[11px] text-[#5F645E]">
                        {order.fulfilmentMode === 'self-pickup'
                          ? 'Self Pickup at Shop Counter'
                          : `Delivery: ${order.customerAddress}`}
                      </p>
                      <p className="pt-1 text-[11px] text-[#646962]">
                        {order.items.length} item
                        {order.items.length === 1 ? '' : 's'}:{' '}
                        {order.items
                          .slice(0, 3)
                          .map((i) => `${i.nameEn} (${i.quantityLabel || i.quantity})`)
                          .join(', ')}
                        {order.items.length > 3
                          ? ` +${order.items.length - 3} more`
                          : ''}
                      </p>
                    </div>

                    {/* UTR & Merchant UPI Reference */}
                    <div className="rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] p-3 text-xs md:col-span-4 space-y-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#757A73]">
                        UPI Transaction Reference (UTR)
                      </p>
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-2">
                        <span className="truncate font-mono text-xs font-bold text-[#1F241F]">
                          {utrValue}
                        </span>
                        {utrValue !== '—' && (
                          <button
                            type="button"
                            onClick={() => handleCopyUtr(order.id, utrValue)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-[#E5DFD3] bg-[#FCFBF7] px-2 py-0.5 text-[10px] font-semibold text-[#4D524C] hover:bg-[#F3EFE6] cursor-pointer"
                          >
                            {copiedUtrId === order.id ? (
                              <>
                                <Check className="h-3 w-3 text-[#236B48]" />
                                <span className="text-[#236B48]">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {order.merchantUpiId && (
                        <p className="truncate text-[11px] text-[#5F645E]">
                          To UPI:{' '}
                          <span className="font-mono font-semibold text-[#1F241F]">
                            {order.merchantUpiId}
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Optional Payment Screenshot Thumbnail */}
                    <div className="rounded-xl border border-[#ECE7DC] bg-[#FCFBF7] p-3 text-xs md:col-span-3 flex flex-col justify-between">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#757A73]">
                        Payment Screenshot
                      </p>
                      {order.paymentScreenshotUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxProof({
                              url: order.paymentScreenshotUrl!,
                              orderNumber: order.orderNumber,
                              utr: utrValue,
                              amount: order.grandTotal,
                            })
                          }
                          className="group relative mt-1.5 flex h-20 w-full items-center justify-center overflow-hidden rounded-lg border border-[#DCE6DF] bg-white cursor-pointer"
                        >
                          <img
                            src={order.paymentScreenshotUrl}
                            alt={`Payment screenshot for ${order.orderNumber}`}
                            className="h-full w-full object-contain"
                          />
                          <span className="absolute inset-0 flex items-center justify-center gap-1 bg-[#1F241F]/45 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                            <Eye className="h-3.5 w-3.5" />
                            <span>View Proof</span>
                          </span>
                        </button>
                      ) : (
                        <div className="mt-1.5 flex h-20 flex-col items-center justify-center rounded-lg border border-dashed border-[#DFD8C8] bg-white/70 text-[10.5px] text-[#8C9189]">
                          <ImageIcon className="h-4 w-4 mb-1 opacity-60" />
                          <span>No screenshot</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Manual Admin Verification / Rejection Actions */}
                  {isAwaiting ? (
                    <div className="flex flex-col gap-2.5 border-t border-[#F2EDE3] pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) =>
                          setNoteByOrder((prev) => ({
                            ...prev,
                            [order.id]: e.target.value,
                          }))
                        }
                        placeholder="Optional verification note or rejection reason..."
                        maxLength={200}
                        className="flex-1 rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] px-3 py-2 text-xs text-[#1F241F] focus:border-[#236B48] focus:bg-white focus:outline-none"
                      />

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void onRejectUpiPayment(
                              order,
                              noteDraft.trim() ||
                                'Payment not received or UTR did not match shop statement.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#F0CFC2] bg-[#FDF0EB] px-3.5 py-2 text-xs font-semibold text-[#B84A27] hover:bg-[#f9e1d8] disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Reject Payment</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void onVerifyUpiPayment(
                              order,
                              noteDraft.trim() ||
                                'Payment received and verified in UPI app'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {busy
                              ? 'Processing...'
                              : 'Verify Payment & Confirm Order'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Verification Audit Trail */
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] ${
                        isVerified
                          ? 'bg-[#F4FAF6] text-[#1E5C3E]'
                          : 'bg-[#FDF0EB] text-[#8E3519]'
                      }`}
                    >
                      <span>
                        <strong>
                          {isVerified ? 'Verified' : 'Rejected'}
                          {order.verifiedByName
                            ? ` by ${order.verifiedByName}`
                            : ''}
                        </strong>
                        {order.paymentVerifiedAtMs
                          ? ` on ${new Date(order.paymentVerifiedAtMs).toLocaleString('en-IN')}`
                          : ''}
                        {order.verificationNote
                          ? ` — ${order.verificationNote}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Screenshot Proof Fullscreen Lightbox */}
      {lightboxProof && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F241F]/65 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Payment Screenshot Proof"
          onClick={() => setLightboxProof(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#ECE7DC] px-4 py-3">
              <div>
                <h4 className="font-display text-sm font-bold text-[#1F241F]">
                  Payment Proof — {lightboxProof.orderNumber}
                </h4>
                <p className="font-mono text-[11px] text-[#5F645E]">
                  UTR: {lightboxProof.utr} · ₹
                  {lightboxProof.amount.toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxProof(null)}
                aria-label="Close proof preview"
                className="rounded-full border border-[#ECE7DC] p-1.5 text-[#4D524C] hover:bg-[#F8F5EE] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#FCFBF7] p-4 flex items-center justify-center">
              <img
                src={lightboxProof.url}
                alt={`Payment proof for ${lightboxProof.orderNumber}`}
                className="max-h-[70vh] w-auto rounded-lg border border-[#ECE7DC] bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

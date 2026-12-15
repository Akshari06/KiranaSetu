import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  PackageMinus,
  PlusCircle,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { StoreInfo } from '../../data/stores';
import {
  ProductDemandEntry,
  SmartRestockSummary,
  StockAlertGroups,
} from '../../utils/shopAnalytics';
import { formatBaseQty } from '../../utils/unitMath';
import { ProductImage } from '../ProductImage';

interface OwnerRestockTabProps {
  ownedStore: StoreInfo;
  smartRestock: SmartRestockSummary;
  stockAlerts: StockAlertGroups;
  onQuickRestock: (productId: string, addBaseQty: number) => Promise<void>;
  restockingId: string | null;
}

export const OwnerRestockTab: React.FC<OwnerRestockTabProps> = ({
  ownedStore,
  smartRestock,
  stockAlerts,
  onQuickRestock,
  restockingId,
}) => {
  const renderRestockCard = (
    item: ProductDemandEntry,
    badgeText: string,
    urgent: boolean
  ) => {
    const busy = restockingId === item.productId;
    return (
      <li
        key={item.productId}
        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#F0EBE1] bg-white p-1">
            <ProductImage
              src={item.image}
              alt={item.nameEn}
              fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold text-[#1F241F]">
                {item.nameEn}
              </p>
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                  urgent
                    ? 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]'
                    : 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                }`}
              >
                {badgeText}
              </span>
              <span className="text-[11px] font-medium text-[#236B48]">
                {item.demandTier}
              </span>
            </div>

            <p className="mt-1 text-xs font-medium text-[#8E3519]">
              {item.recommendationAlert}
            </p>

            <p className="mt-1 text-[11px] text-[#646962] tabular-nums">
              Available: <strong>{item.currentStockLabel}</strong> · Min Alert:{' '}
              {item.minAlertLabel} · 30d Completed Sales:{' '}
              <strong>
                {item.sold30dLabel} ({item.sold30dOrderCount} order
                {item.sold30dOrderCount === 1 ? '' : 's'})
              </strong>
              {item.daysOfStockLeft !== null
                ? ` · ~${item.daysOfStockLeft} day${item.daysOfStockLeft === 1 ? '' : 's'} left`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 sm:flex-col sm:items-end">
          <p className="text-[11px] text-[#5F645E] tabular-nums">
            Suggested restock:{' '}
            <strong className="text-[#1F241F]">
              +{item.recommendedRestockLabel}
            </strong>
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onQuickRestock(item.productId, item.recommendedRestockBase)
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1B5539] disabled:opacity-50 whitespace-nowrap cursor-pointer tabular-nums"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>
              {busy
                ? 'Restocking...'
                : `Restock +${item.recommendedRestockLabel}`}
            </span>
          </button>
        </div>
      </li>
    );
  };

  const priorityCount =
    smartRestock.highDemandLowStock.length +
    smartRestock.velocityRestockNeeded.length;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-display text-base font-semibold text-[#1F241F]">
          Smart Stock Recommendations — {ownedStore.nameEn}
        </h3>
        <p className="text-xs text-[#666B64]">
          Automated restocking guidance calculated from recent completed orders,
          live inventory counts, and slow-moving stock analysis.
        </p>
      </div>

      {/* Top 4 Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#F0CFC2] bg-[#FDF6F3] p-4">
          <p className="text-xs font-medium text-[#8E3519]">
            High Demand & Low Stock
          </p>
          <p className="font-display mt-1 text-2xl font-semibold text-[#B84A27] tabular-nums">
            {smartRestock.highDemandLowStock.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#9A4B32]">
            Immediate restock priority
          </p>
        </div>

        <div className="rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] p-4">
          <p className="text-xs font-medium text-[#7A4A06]">
            Low / Out of Stock Total
          </p>
          <p className="font-display mt-1 text-2xl font-semibold text-[#A0620A] tabular-nums">
            {smartRestock.lowStockCount + smartRestock.outOfStockCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#8E5B0C] tabular-nums">
            {smartRestock.outOfStockCount} out · {smartRestock.lowStockCount} low
          </p>
        </div>

        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-4">
          <p className="text-xs font-medium text-[#5F645E]">
            Slow-Moving Products
          </p>
          <p className="font-display mt-1 text-2xl font-semibold text-[#1F241F] tabular-nums">
            {smartRestock.slowMovingProducts.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B7069]">
            In stock, 0 sales in 30d
          </p>
        </div>

        <div className="rounded-2xl border border-[#CFDDF6] bg-[#F4F7FD] p-4">
          <p className="text-xs font-medium text-[#1E3566]">
            Approaching Expiry
          </p>
          <p className="font-display mt-1 text-2xl font-semibold text-[#2C5199] tabular-nums">
            {stockAlerts.approachingExpiry.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#45639E]">Within 14 days</p>
        </div>
      </div>

      {/* Section 1: High Demand & Low Stock Priority Alerts */}
      <div className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white">
        <div className="flex items-center justify-between border-b border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#B84A27]" />
            <h4 className="text-xs font-semibold text-[#1F241F]">
              High-Demand Restock Alerts ({priorityCount})
            </h4>
          </div>
          <span className="text-[11px] text-[#666B64]">
            Based on actual completed sales velocity
          </span>
        </div>

        {priorityCount === 0 ? (
          <div className="px-6 py-8 text-center">
            <CheckCircle2 className="mx-auto h-7 w-7 text-[#236B48]" />
            <p className="mt-2 text-xs font-semibold text-[#1F241F]">
              No high-demand stockouts detected
            </p>
            <p className="mt-0.5 text-[11px] text-[#646962]">
              All frequently purchased products have healthy stock levels right now.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F3EFE6]">
            {smartRestock.highDemandLowStock.map((item) =>
              renderRestockCard(
                item,
                item.stockStatus === 'Out of Stock'
                  ? 'Critical · Out of Stock'
                  : 'High Priority · Low Stock',
                true
              )
            )}
            {smartRestock.velocityRestockNeeded.map((item) =>
              renderRestockCard(
                item,
                `Selling Fast · ~${item.daysOfStockLeft}d left`,
                false
              )
            )}
          </ul>
        )}
      </div>

      {/* Section 2: General Out-of-Stock & Low-Stock Items */}
      {(stockAlerts.outOfStock.length > 0 || stockAlerts.lowStock.length > 0) && (
        <div className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white">
          <div className="flex items-center justify-between border-b border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3">
            <div className="flex items-center gap-2">
              <PackageMinus className="h-4 w-4 text-[#A0620A]" />
              <h4 className="text-xs font-semibold text-[#1F241F]">
                All Low Stock & Out of Stock Items (
                {stockAlerts.outOfStock.length + stockAlerts.lowStock.length})
              </h4>
            </div>
          </div>
          <ul className="divide-y divide-[#F3EFE6]">
            {[...stockAlerts.outOfStock, ...stockAlerts.lowStock]
              .slice(0, 15)
              .map((alert) => {
                const restockBase = Math.max(
                  alert.minStockAlert * 2,
                  alert.unitConfig.priceUnitBaseQty * 5
                );
                const restockLabel = formatBaseQty(restockBase, alert.unitConfig);
                const busy = restockingId === alert.product.id;
                return (
                  <li
                    key={alert.product.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                        <ProductImage
                          src={alert.product.image}
                          alt={alert.product.nameEn}
                          fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-xs font-semibold text-[#1F241F]">
                            {alert.product.nameEn}
                          </p>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              alert.stockQty === 0
                                ? 'border-[#F0CFC2] bg-[#FDF0EB] text-[#B84A27]'
                                : 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                            }`}
                          >
                            {alert.stockQty === 0 ? 'Out of Stock' : 'Low Stock'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#666B64] tabular-nums">
                          Current: {formatBaseQty(alert.stockQty, alert.unitConfig)} · Min Alert:{' '}
                          {formatBaseQty(alert.minStockAlert, alert.unitConfig)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onQuickRestock(alert.product.id, restockBase)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C5DEC9] bg-[#EAF5EE] px-3 py-1.5 text-[11px] font-semibold text-[#1E5C3E] hover:bg-[#dcefe2] disabled:opacity-50 whitespace-nowrap cursor-pointer tabular-nums"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      <span>{busy ? 'Adding...' : `+ Add ${restockLabel}`}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      )}

      {/* Section 3: Slow-Moving / Infrequently Sold Products */}
      <div className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-[#5F645E]" />
            <h4 className="text-xs font-semibold text-[#1F241F]">
              Products That Have Not Sold Frequently ({smartRestock.slowMovingProducts.length})
            </h4>
          </div>
          <span className="text-[11px] text-[#666B64]">
            Stocked items with zero completed sales in the last 30 days
          </span>
        </div>

        {smartRestock.slowMovingProducts.length === 0 ? (
          <div className="px-6 py-8 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-[#236B48]" />
            <p className="mt-2 text-xs font-semibold text-[#1F241F]">
              Every stocked item has recorded sales recently
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECE7DC] bg-[#FCFBF7] text-[11px] font-semibold text-[#5F645E]">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5 text-right">Stock On Hand</th>
                  <th className="px-3 py-2.5 text-right">Est. Stock Value</th>
                  <th className="px-4 py-2.5">Suggestion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE6]">
                {smartRestock.slowMovingProducts.slice(0, 12).map((item) => (
                  <tr key={item.productId} className="hover:bg-[#FCFBF7]">
                    <td className="px-4 py-2.5 font-semibold text-[#1F241F]">
                      {item.nameEn}
                    </td>
                    <td className="px-3 py-2.5 text-[#666B64]">
                      {item.category}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#3C413B]">
                      {item.currentStockLabel}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#1F241F]">
                      ₹{item.stockValueRs.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-[#646962]">
                      Avoid reordering until current stock moves; consider local bundle/offer.
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 4: Approaching Expiry (if any) */}
      {stockAlerts.approachingExpiry.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-[#CFDDF6] bg-white">
          <div className="flex items-center gap-2 border-b border-[#CFDDF6] bg-[#F4F7FD] px-4 py-3">
            <CalendarClock className="h-4 w-4 text-[#2C5199]" />
            <h4 className="text-xs font-semibold text-[#1E3566]">
              Approaching Expiry Within 14 Days ({stockAlerts.approachingExpiry.length})
            </h4>
          </div>
          <ul className="divide-y divide-[#F2EDE3]">
            {stockAlerts.approachingExpiry.map((alert) => (
              <li
                key={alert.product.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <span className="font-semibold text-[#1F241F]">
                  {alert.product.nameEn}
                </span>
                <span className="text-[11px] font-semibold text-[#2C5199] tabular-nums">
                  Expires: {alert.expiryDate} (
                  {alert.daysUntilExpiry !== undefined && alert.daysUntilExpiry <= 0
                    ? 'Expired'
                    : `${alert.daysUntilExpiry}d left`}
                  )
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Download,
  IndianRupee,
  TrendingUp,
} from 'lucide-react';
import { Product } from '../../data/products';
import { StoreInfo } from '../../data/stores';
import { KiranaOrder, ShopProductCostRecord } from '../../types';
import {
  computeBestSellingProducts,
  computeSalesPerformanceSeries,
  computeSalesPeriodSummary,
  SalesGranularity,
} from '../../utils/shopAnalytics';
import { SalesPerformanceChart } from './OwnerCharts';
import { ProductImage } from '../ProductImage';

interface OwnerSalesReportsTabProps {
  ownedStore: StoreInfo;
  shopOrders: KiranaOrder[];
  shopCosts: Record<string, ShopProductCostRecord>;
  catalogMap: Record<string, Product>;
  onOpenInventoryForCosts: () => void;
}

export const OwnerSalesReportsTab: React.FC<OwnerSalesReportsTabProps> = ({
  ownedStore,
  shopOrders,
  shopCosts,
  catalogMap,
  onOpenInventoryForCosts,
}) => {
  const [granularity, setGranularity] = useState<SalesGranularity>('daily');
  const [bestSellerWindow, setBestSellerWindow] = useState<
    'today' | '7d' | '30d' | 'all'
  >('30d');

  const dailySummary = useMemo(
    () => computeSalesPeriodSummary(shopOrders, shopCosts, 'today'),
    [shopOrders, shopCosts]
  );
  const weeklySummary = useMemo(
    () => computeSalesPeriodSummary(shopOrders, shopCosts, '7d'),
    [shopOrders, shopCosts]
  );
  const monthlySummary = useMemo(
    () => computeSalesPeriodSummary(shopOrders, shopCosts, '30d'),
    [shopOrders, shopCosts]
  );
  const allTimeSummary = useMemo(
    () => computeSalesPeriodSummary(shopOrders, shopCosts, 'all'),
    [shopOrders, shopCosts]
  );

  const chartSeries = useMemo(
    () => computeSalesPerformanceSeries(shopOrders, shopCosts, granularity),
    [shopOrders, shopCosts, granularity]
  );

  const bestSelling = useMemo(
    () => computeBestSellingProducts(shopOrders, bestSellerWindow, catalogMap),
    [shopOrders, bestSellerWindow, catalogMap]
  );

  const totalBestSellingRevenue = useMemo(
    () => bestSelling.reduce((sum, item) => sum + item.salesValue, 0),
    [bestSelling]
  );

  const handleExportCsv = () => {
    const completed = shopOrders.filter(
      (o) => o.status === 'Completed' || o.status === 'Delivered'
    );
    const headers = [
      'Order Number',
      'Date',
      'Customer',
      'Fulfilment',
      'Payment Method',
      'Items Count',
      'Subtotal (INR)',
      'Discount (INR)',
      'Delivery Fee (INR)',
      'Grand Total (INR)',
    ];
    const rows = completed.map((o) => [
      o.orderNumber,
      new Date(o.createdAtMs).toISOString(),
      `"${o.customerName.replace(/"/g, '""')}"`,
      o.fulfilmentMode,
      o.paymentMethod,
      String(o.items.length),
      String(o.subtotal),
      String(o.discount),
      String(o.deliveryFee),
      String(o.grandTotal),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ownedStore.id}-sales-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-[#1F241F]">
            Sales Reports — {ownedStore.nameEn}
          </h3>
          <p className="text-xs text-[#666B64]">
            Actual completed sales revenue, gross profit, and best-selling
            products
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={allTimeSummary.completedCount === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#C5DEC9] bg-[#EAF5EE] px-3.5 py-2 text-xs font-semibold text-[#1E5C3E] transition-colors hover:bg-[#dcefe2] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Total Sales + Daily, Weekly, Monthly Revenue Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            title: 'Total Sales (All Time)',
            summary: allTimeSummary,
            highlight: true,
          },
          {
            title: 'Daily Revenue (Today)',
            summary: dailySummary,
            highlight: false,
          },
          {
            title: 'Weekly Revenue (7 Days)',
            summary: weeklySummary,
            highlight: false,
          },
          {
            title: 'Monthly Revenue (30 Days)',
            summary: monthlySummary,
            highlight: false,
          },
        ].map(({ title, summary, highlight }) => (
          <div
            key={title}
            className={`rounded-2xl border p-4 ${
              highlight
                ? 'border-[#236B48] bg-[#236B48] text-white'
                : 'border-[#ECE7DC] bg-white text-[#1F241F]'
            }`}
          >
            <p
              className={`text-xs font-medium ${
                highlight ? 'text-[#D6EFE0]' : 'text-[#5F645E]'
              }`}
            >
              {title}
            </p>
            <p className="font-display mt-1.5 text-2xl font-semibold tabular-nums">
              ₹{summary.revenue.toLocaleString('en-IN')}
            </p>
            <div
              className={`mt-2 space-y-0.5 text-[11px] tabular-nums ${
                highlight ? 'text-[#D6EFE0]' : 'text-[#666B64]'
              }`}
            >
              <p>
                {summary.completedCount} completed order
                {summary.completedCount === 1 ? '' : 's'} · Avg ₹
                {summary.avgOrderValue.toLocaleString('en-IN')}
              </p>
              <p>
                Profit:{' '}
                <strong
                  className={
                    highlight
                      ? 'text-white'
                      : summary.estimatedProfit === null
                        ? 'text-[#A0620A]'
                        : 'text-[#236B48]'
                  }
                >
                  {summary.estimatedProfit === null
                    ? 'Enter cost prices'
                    : `₹${summary.estimatedProfit.toLocaleString('en-IN')}`}
                </strong>
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Missing Purchase Costs Notice (Transparent Profit Calculation) */}
      {allTimeSummary.missingCostCount > 0 && allTimeSummary.completedCount > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#EED9B7] bg-[#FEF9EE] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-[#7A4A06]">
            <IndianRupee className="mt-0.5 h-4 w-4 shrink-0 text-[#B27412]" />
            <div>
              <p className="font-semibold">
                Purchase cost prices missing for {allTimeSummary.missingCostCount}{' '}
                sold product{allTimeSummary.missingCostCount === 1 ? '' : 's'}
              </p>
              <p className="mt-0.5 text-[#8E5B0C]">
                Add private purchase costs in Inventory Management to compute exact gross profit across all reports.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenInventoryForCosts}
            className="rounded-xl bg-[#236B48] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1B5539] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Enter Cost Prices
          </button>
        </div>
      )}

      {/* Sales Performance Chart */}
      <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-base font-semibold text-[#1F241F]">
              Sales Performance Chart
            </h4>
            <p className="text-xs text-[#666B64]">
              Revenue trend from completed orders — hover or tap bars for exact figures
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-xs font-semibold">
            {(
              [
                ['daily', 'Daily (7d)'],
                ['weekly', 'Weekly (4w)'],
                ['monthly', 'Monthly (6m)'],
              ] as const
            ).map(([g, label]) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-lg px-3 py-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  granularity === g
                    ? 'bg-white text-[#1F241F] shadow-2xs'
                    : 'text-[#646962] hover:text-[#1F241F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <SalesPerformanceChart buckets={chartSeries} height={255} />
      </div>

      {/* Best-Selling Products Table */}
      <div className="overflow-hidden rounded-2xl border border-[#ECE7DC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE7DC] bg-[#F8F5EE] px-4 py-3">
          <div>
            <h4 className="font-display text-sm font-semibold text-[#1F241F]">
              Best-Selling Products
            </h4>
            <p className="text-[11px] text-[#666B64]">
              Ranked by actual revenue from completed orders
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-[#E5DFD3] bg-white p-0.5 text-[11px] font-semibold">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
              ] as const
            ).map(([w, label]) => (
              <button
                key={w}
                type="button"
                onClick={() => setBestSellerWindow(w)}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  bestSellerWindow === w
                    ? 'bg-[#236B48] text-white'
                    : 'text-[#646962] hover:text-[#1F241F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {bestSelling.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <TrendingUp className="mx-auto h-7 w-7 text-[#9EA29A]" />
            <p className="mt-2 text-xs font-semibold text-[#1F241F]">
              No completed product sales in this period
            </p>
            <p className="mt-0.5 text-[11px] text-[#646962]">
              Complete customer orders to generate live best-seller rankings.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECE7DC] bg-[#FCFBF7] text-[11px] font-semibold text-[#5F645E]">
                <tr>
                  <th className="px-4 py-2.5">Rank</th>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="px-3 py-2.5 text-right">Orders</th>
                  <th className="px-3 py-2.5 text-right">Quantity Sold</th>
                  <th className="px-3 py-2.5 text-right">Revenue ₹</th>
                  <th className="px-4 py-2.5 text-right">Sales Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE6]">
                {bestSelling.map((entry) => {
                  const share =
                    totalBestSellingRevenue > 0
                      ? Math.round(
                          (entry.salesValue / totalBestSellingRevenue) * 1000
                        ) / 10
                      : 0;
                  return (
                    <tr key={entry.productId} className="hover:bg-[#FCFBF7]">
                      <td className="px-4 py-2.5 font-semibold text-[#7A7E77] tabular-nums">
                        #{entry.rank}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                            <ProductImage
                              src={entry.image}
                              alt={entry.nameEn}
                              fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
                            />
                          </div>
                          <span className="font-semibold text-[#1F241F]">
                            {entry.nameEn}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#3C413B]">
                        {entry.orderCount}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#3C413B]">
                        {entry.quantitySoldLabel}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[#236B48] tabular-nums">
                        ₹{entry.salesValue.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <div className="inline-flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#EFECE4]">
                            <div
                              className="h-full rounded-full bg-[#236B48]"
                              style={{ width: `${Math.min(100, Math.max(4, share))}%` }}
                            />
                          </div>
                          <span className="w-10 text-right text-[11px] font-medium text-[#5F645E]">
                            {share}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

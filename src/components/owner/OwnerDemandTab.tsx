import React, { useMemo, useState } from 'react';
import {
  Flame,
  PlusCircle,
  Search,
  TrendingUp,
} from 'lucide-react';
import { StoreInfo } from '../../data/stores';
import {
  DemandPeriod,
  DemandTier,
  ProductDemandAnalytics,
  SalesPeriodSummary,
} from '../../utils/shopAnalytics';
import { DemandBarChart, DemandTierDistribution } from './OwnerCharts';
import { ProductImage } from '../ProductImage';

interface OwnerDemandTabProps {
  ownedStore: StoreInfo;
  period: DemandPeriod;
  onPeriodChange: (p: DemandPeriod) => void;
  analytics: ProductDemandAnalytics;
  periodSummaries: SalesPeriodSummary[];
  onQuickRestock: (productId: string, addBaseQty: number) => Promise<void>;
  restockingId: string | null;
}

export const OwnerDemandTab: React.FC<OwnerDemandTabProps> = ({
  ownedStore,
  period,
  onPeriodChange,
  analytics,
  periodSummaries,
  onQuickRestock,
  restockingId,
}) => {
  const [tierFilter, setTierFilter] = useState<'all' | DemandTier>('all');
  const [chartMetric, setChartMetric] = useState<'orders' | 'revenue'>('orders');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analytics.entries.filter((e) => {
      if (tierFilter !== 'all' && e.demandTier !== tierFilter) return false;
      if (!q) return true;
      return (
        e.nameEn.toLowerCase().includes(q) ||
        e.nameKn.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [analytics.entries, tierFilter, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Header & Period Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base font-semibold text-[#1F241F]">
            Product Demand Analytics — {ownedStore.nameEn}
          </h3>
          <p className="text-xs text-[#666B64]">
            Calculated strictly from actual completed orders ({analytics.completedOrdersInPeriod}{' '}
            completed order{analytics.completedOrdersInPeriod === 1 ? '' : 's'} in selected window)
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-xs font-semibold">
          {(
            [
              ['today', 'Daily'],
              ['7d', 'Weekly'],
              ['30d', 'Monthly'],
              ['all', 'All Time'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onPeriodChange(val)}
              className={`rounded-lg px-3 py-1.5 transition-all cursor-pointer whitespace-nowrap ${
                period === val
                  ? 'bg-white text-[#1F241F] shadow-2xs'
                  : 'text-[#646962] hover:text-[#1F241F]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Daily / Weekly / Monthly Sales Insights Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {periodSummaries.map((sum) => (
          <div
            key={sum.period}
            className={`rounded-2xl border p-4 transition-colors ${
              period === sum.period
                ? 'border-[#236B48] bg-[#F4FAF6]'
                : 'border-[#ECE7DC] bg-white'
            }`}
          >
            <p className="text-xs font-medium text-[#5F645E]">{sum.label}</p>
            <p className="font-display mt-1 text-xl font-semibold text-[#1F241F] tabular-nums">
              ₹{sum.revenue.toLocaleString('en-IN')}
            </p>
            <p className="mt-1 text-[11px] text-[#666B64] tabular-nums">
              {sum.completedCount} completed order{sum.completedCount === 1 ? '' : 's'} ·{' '}
              {sum.itemsSold} item{sum.itemsSold === 1 ? '' : 's'} sold
            </p>
          </div>
        ))}
      </div>

      {/* Visual Charts Row: Top Selling Products Bar Chart + Demand Tier Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-semibold text-[#1F241F]">
                Top Selling Products Chart
              </h4>
              <p className="text-[11px] text-[#666B64]">
                Most frequently purchased items & revenue from completed orders
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[#E5DFD3] bg-[#F8F5EE] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  chartMetric === 'orders'
                    ? 'bg-white text-[#1F241F] shadow-2xs'
                    : 'text-[#646962]'
                }`}
              >
                By Frequency
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  chartMetric === 'revenue'
                    ? 'bg-white text-[#1F241F] shadow-2xs'
                    : 'text-[#646962]'
                }`}
              >
                By Sales ₹
              </button>
            </div>
          </div>

          <DemandBarChart entries={analytics.topSelling} metric={chartMetric} />
        </div>

        <div className="rounded-2xl border border-[#ECE7DC] bg-white p-5 lg:col-span-5 flex flex-col justify-between gap-4">
          <div>
            <h4 className="font-display text-sm font-semibold text-[#1F241F]">
              Demand Category Breakdown
            </h4>
            <p className="mb-4 text-[11px] text-[#666B64]">
              Products grouped into High, Medium, and Low Demand from completed
              order frequency
            </p>
            <DemandTierDistribution
              high={analytics.highDemandCount}
              medium={analytics.mediumDemandCount}
              low={analytics.lowDemandCount}
            />
          </div>

          <div className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1F241F]">
                Products Needing Restock
              </span>
              <span className="font-bold text-[#B84A27] tabular-nums">
                {analytics.restockCandidates.length}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#646962]">
              Calculated by comparing each product’s available stock against its
              actual 30-day completed sales velocity and minimum threshold.
            </p>
          </div>
        </div>
      </div>

      {/* Filterable Product Demand & Restock Recommendation Table */}
      <div className="rounded-2xl border border-[#ECE7DC] bg-white">
        <div className="flex flex-col gap-3 border-b border-[#ECE7DC] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All Products (${analytics.entries.length})`],
                ['High Demand', `High Demand (${analytics.highDemandCount})`],
                ['Medium Demand', `Medium (${analytics.mediumDemandCount})`],
                ['Low Demand', `Low Demand (${analytics.lowDemandCount})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTierFilter(val)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                  tierFilter === val
                    ? 'border-[#236B48] bg-[#236B48] text-white'
                    : 'border-[#E5DFD3] bg-[#FCFBF7] text-[#4D524C] hover:bg-[#F3EFE6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A7E77]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search demand table..."
              className="w-full rounded-xl border border-[#E5DFD3] bg-[#FCFBF7] py-1.5 pl-8 pr-3 text-xs focus:border-[#236B48] focus:outline-none"
            />
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Flame className="mx-auto h-7 w-7 text-[#9EA29A]" />
            <p className="mt-2 text-xs font-semibold text-[#1F241F]">
              No products in this demand tier
            </p>
            <p className="mt-0.5 text-[11px] text-[#6B7069]">
              Try switching the period or demand category filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#ECE7DC] bg-[#F8F5EE] text-[11px] font-semibold text-[#5F645E]">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-2.5 py-2.5">Demand Level</th>
                  <th className="px-2.5 py-2.5 text-right">Completed Orders</th>
                  <th className="px-2.5 py-2.5 text-right">Qty Sold</th>
                  <th className="px-2.5 py-2.5 text-right">Sales ₹</th>
                  <th className="px-2.5 py-2.5 text-right">Available Stock</th>
                  <th className="px-4 py-2.5 text-right">Restock Suggestion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE6]">
                {filteredEntries.map((item) => {
                  const busy = restockingId === item.productId;
                  return (
                    <tr
                      key={item.productId}
                      className="transition-colors hover:bg-[#FCFBF7]"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0EBE1] bg-white p-1">
                            <ProductImage
                              src={item.image}
                              alt={item.nameEn}
                              fallbackIconClassName="h-4 w-4 text-[#9EA29A]"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#1F241F]">
                              {item.nameEn}
                            </p>
                            <p className="text-[11px] text-[#666B64]">
                              {item.category}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            item.demandTier === 'High Demand'
                              ? 'border-[#C5DEC9] bg-[#EAF5EE] text-[#1E5C3E]'
                              : item.demandTier === 'Medium Demand'
                                ? 'border-[#EED9B7] bg-[#FEF5E2] text-[#8E5B0C]'
                                : 'border-[#E5DFD3] bg-[#F8F5EE] text-[#646962]'
                          }`}
                        >
                          {item.demandTier}
                        </span>
                      </td>

                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#1F241F] tabular-nums">
                        {item.completedOrderCount}
                      </td>

                      <td className="px-2.5 py-2.5 text-right font-medium text-[#3C413B] tabular-nums">
                        {item.quantitySoldLabel}
                      </td>

                      <td className="px-2.5 py-2.5 text-right font-semibold text-[#236B48] tabular-nums">
                        ₹{item.revenue.toLocaleString('en-IN')}
                      </td>

                      <td className="px-2.5 py-2.5 text-right tabular-nums">
                        <span
                          className={`font-semibold ${
                            item.stockStatus === 'Out of Stock'
                              ? 'text-[#B84A27]'
                              : item.stockStatus === 'Low Stock'
                                ? 'text-[#9A5E08]'
                                : 'text-[#1F241F]'
                          }`}
                        >
                          {item.currentStockLabel}
                        </span>
                        <span className="block text-[10px] text-[#7A7E77]">
                          {item.stockStatus}
                        </span>
                      </td>

                      <td className="px-4 py-2.5 text-right">
                        {item.needsRestock ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void onQuickRestock(
                                item.productId,
                                item.recommendedRestockBase
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#236B48] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1B5539] disabled:opacity-50 whitespace-nowrap cursor-pointer tabular-nums"
                          >
                            <PlusCircle className="h-3 w-3" />
                            <span>
                              {busy
                                ? 'Adding...'
                                : `Add +${item.recommendedRestockLabel}`}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#6B7069]">
                            Stock sufficient
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {analytics.completedOrdersInPeriod === 0 && (
        <div className="rounded-2xl border border-[#ECE7DC] bg-white px-6 py-6 text-center">
          <TrendingUp className="mx-auto h-6 w-6 text-[#236B48]" />
          <p className="mt-2 text-xs font-semibold text-[#1F241F]">
            Waiting for completed orders in this timeframe
          </p>
          <p className="mt-0.5 text-[11px] text-[#646962]">
            Demand tiers, top-selling charts, and velocity-based restock quantities update live as orders are completed in the Orders tab.
          </p>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import {
  ProductDemandEntry,
  SalesTimeBucket,
} from '../../utils/shopAnalytics';

interface SalesPerformanceChartProps {
  buckets: SalesTimeBucket[];
  height?: number;
  compact?: boolean;
}

export const SalesPerformanceChart: React.FC<SalesPerformanceChartProps> = ({
  buckets,
  height = 240,
  compact = false,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxRev = Math.max(100, ...buckets.map((b) => b.revenue));
  const hasAnyRevenue = buckets.some((b) => b.revenue > 0);

  // Nice rounded Y-axis ceiling
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxRev)));
  const yMax = Math.ceil((maxRev * 1.15) / magnitude) * magnitude;

  const padLeft = compact ? 42 : 54;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const vbWidth = 640;
  const vbHeight = height;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;

  const stepX = buckets.length > 0 ? plotW / buckets.length : plotW;
  const barW = Math.min(48, Math.max(18, stepX * 0.48));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: Math.round(yMax * ratio),
    y: padTop + plotH - ratio * plotH,
  }));

  const activeBucket = hoveredIdx !== null ? buckets[hoveredIdx] : null;

  // Trend polyline points through bar centers
  const linePoints = buckets
    .map((b, i) => {
      const cx = padLeft + i * stepX + stepX / 2;
      const cy = padTop + plotH - (b.revenue / yMax) * plotH;
      return `${cx},${cy}`;
    })
    .join(' ');

  return (
    <div className="relative w-full">
      {activeBucket && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCEAE1] bg-[#F4FAF6] px-3 py-1.5 text-xs">
          <span className="font-semibold text-[#1B4F36]">
            {activeBucket.fullLabel}
          </span>
          <div className="flex items-center gap-3 tabular-nums text-[#2A332D]">
            <span>
              Revenue:{' '}
              <strong className="text-[#236B48]">
                ₹{activeBucket.revenue.toLocaleString('en-IN')}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Completed Orders: <strong>{activeBucket.ordersCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Items: <strong>{activeBucket.itemsSold}</strong>
            </span>
          </div>
        </div>
      )}

      <div className="w-full overflow-x-auto soft-scroll">
        <svg
          viewBox={`0 0 ${vbWidth} ${vbHeight}`}
          className="h-auto w-full min-w-[340px]"
          role="img"
          aria-label="Sales performance revenue chart"
        >
          {/* Horizontal gridlines & Y-axis labels */}
          {yTicks.map((tick) => (
            <g key={tick.ratio}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={vbWidth - padRight}
                y2={tick.y}
                stroke={tick.ratio === 0 ? '#D8D2C5' : '#EFECE4'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-[#757A73] text-[10px]"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                ₹{tick.value >= 1000 ? `${(tick.value / 1000).toFixed(tick.value % 1000 === 0 ? 0 : 1)}k` : tick.value}
              </text>
            </g>
          ))}

          {/* Bars */}
          {buckets.map((bucket, idx) => {
            const barH = Math.max(
              bucket.revenue > 0 ? 4 : 0,
              (bucket.revenue / yMax) * plotH
            );
            const cx = padLeft + idx * stepX + stepX / 2;
            const x = cx - barW / 2;
            const y = padTop + plotH - barH;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={bucket.key}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() =>
                  setHoveredIdx((prev) => (prev === idx ? null : idx))
                }
                className="cursor-pointer"
              >
                {/* Invisible hit zone for easy mobile/desktop hover */}
                <rect
                  x={padLeft + idx * stepX}
                  y={padTop}
                  width={stepX}
                  height={plotH}
                  fill={isHovered ? 'rgba(35,107,72,0.04)' : 'transparent'}
                  rx="6"
                />
                {barH > 0 ? (
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx="6"
                    fill={isHovered ? '#1B5539' : '#236B48'}
                    fillOpacity={isHovered ? 1 : 0.88}
                  />
                ) : (
                  <rect
                    x={x}
                    y={padTop + plotH - 3}
                    width={barW}
                    height={3}
                    rx="1.5"
                    fill="#E6E1D6"
                  />
                )}

                {/* Value label above bar on hover or when non-zero & compact */}
                {bucket.revenue > 0 && (isHovered || buckets.length <= 7) && (
                  <text
                    x={cx}
                    y={Math.max(12, y - 6)}
                    textAnchor="middle"
                    className={`text-[10px] font-semibold ${
                      isHovered ? 'fill-[#1B5539]' : 'fill-[#525851]'
                    }`}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    ₹{bucket.revenue >= 1000
                      ? `${(bucket.revenue / 1000).toFixed(1)}k`
                      : Math.round(bucket.revenue)}
                  </text>
                )}

                {/* X-axis label */}
                <text
                  x={cx}
                  y={vbHeight - 10}
                  textAnchor="middle"
                  className={`text-[10.5px] ${
                    isHovered
                      ? 'fill-[#1F241F] font-semibold'
                      : 'fill-[#666B64] font-medium'
                  }`}
                >
                  {bucket.label}
                </text>
              </g>
            );
          })}

          {/* Subtle trend connector line when data exists */}
          {hasAnyRevenue && buckets.length > 1 && (
            <polyline
              fill="none"
              stroke="#14452D"
              strokeWidth="1.75"
              strokeOpacity="0.45"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={linePoints}
              pointerEvents="none"
            />
          )}
        </svg>
      </div>

      {!hasAnyRevenue && (
        <p className="mt-1 text-center text-xs text-[#6B7069]">
          Completed order revenue will plot here automatically as orders are marked Completed.
        </p>
      )}
    </div>
  );
};

interface DemandBarChartProps {
  entries: ProductDemandEntry[];
  metric: 'orders' | 'revenue';
}

export const DemandBarChart: React.FC<DemandBarChartProps> = ({
  entries,
  metric,
}) => {
  const top = entries.slice(0, 8);
  const maxVal = Math.max(
    1,
    ...top.map((e) => (metric === 'orders' ? e.completedOrderCount : e.revenue))
  );

  if (top.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[#6B7069]">
        No completed product sales in this period yet. Complete customer orders to see live demand charts.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {top.map((entry) => {
        const val =
          metric === 'orders' ? entry.completedOrderCount : entry.revenue;
        const pct = Math.max(6, Math.round((val / maxVal) * 100));
        const barColor =
          entry.demandTier === 'High Demand'
            ? '#236B48'
            : entry.demandTier === 'Medium Demand'
              ? '#4B966E'
              : '#9EB8A8';

        return (
          <div key={entry.productId} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold text-[#1F241F]">
                  {entry.nameEn}
                </span>
                <span className="hidden text-[11px] text-[#6B7069] sm:inline">
                  · {entry.demandTier}
                </span>
              </div>
              <div className="shrink-0 text-right tabular-nums text-[#3C413B]">
                <span className="font-semibold text-[#1F241F]">
                  {metric === 'orders'
                    ? `${entry.completedOrderCount} order${entry.completedOrderCount === 1 ? '' : 's'}`
                    : `₹${entry.revenue.toLocaleString('en-IN')}`}
                </span>
                <span className="ml-2 text-[11px] text-[#666B64]">
                  ({entry.quantitySoldLabel})
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1EDE4]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface DemandTierDistributionProps {
  high: number;
  medium: number;
  low: number;
}

export const DemandTierDistribution: React.FC<DemandTierDistributionProps> = ({
  high,
  medium,
  low,
}) => {
  const total = Math.max(1, high + medium + low);
  const highPct = Math.round((high / total) * 100);
  const medPct = Math.round((medium / total) * 100);
  const lowPct = Math.max(0, 100 - highPct - medPct);

  return (
    <div className="space-y-3">
      <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
        {high > 0 && (
          <div
            style={{ width: `${Math.max(4, highPct)}%` }}
            className="bg-[#236B48] transition-all"
            title={`High Demand: ${high} products (${highPct}%)`}
          />
        )}
        {medium > 0 && (
          <div
            style={{ width: `${Math.max(4, medPct)}%` }}
            className="bg-[#64A882] transition-all"
            title={`Medium Demand: ${medium} products (${medPct}%)`}
          />
        )}
        {low > 0 && (
          <div
            style={{ width: `${Math.max(4, lowPct)}%` }}
            className="bg-[#D5DFD8] transition-all"
            title={`Low Demand: ${low} products (${lowPct}%)`}
          />
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
        <div className="rounded-xl border border-[#DCEAE1] bg-[#F4FAF6] px-3 py-2">
          <p className="text-[11px] font-medium text-[#236B48]">High Demand</p>
          <p className="mt-0.5 text-base font-bold text-[#1B4F36]">{high}</p>
          <p className="text-[10px] text-[#5F6D64]">{highPct}% of catalog</p>
        </div>
        <div className="rounded-xl border border-[#E5EDE8] bg-[#FAFDFB] px-3 py-2">
          <p className="text-[11px] font-medium text-[#3D7A5B]">Medium Demand</p>
          <p className="mt-0.5 text-base font-bold text-[#1F241F]">{medium}</p>
          <p className="text-[10px] text-[#5F6D64]">{medPct}% of catalog</p>
        </div>
        <div className="rounded-xl border border-[#ECE7DC] bg-[#FAF8F3] px-3 py-2">
          <p className="text-[11px] font-medium text-[#646962]">Low Demand</p>
          <p className="mt-0.5 text-base font-bold text-[#1F241F]">{low}</p>
          <p className="text-[10px] text-[#6B7069]">{lowPct}% of catalog</p>
        </div>
      </div>
    </div>
  );
};

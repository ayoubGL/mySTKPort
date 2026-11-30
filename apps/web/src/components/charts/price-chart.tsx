"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import type { HoldingDetail } from "@/lib/api";
import { formatCurrency, formatDate, parseDate, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

export function PriceChart({
  prices,
  currency,
}: {
  prices: HoldingDetail["price_history"];
  currency: string;
}) {
  const gradientId = `price-fill-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();
  const data = prices.map((point) => ({
    date: point.date,
    close: parseNumber(point.close),
    label: formatDate(point.date, { month: "short", year: "2-digit" }),
  }));

  if (data.length < 2) {
    return (
      <div className="flex h-[260px] items-center justify-center text-center text-[12px] text-muted">
        Price history will fill after a successful market-data refresh.
      </div>
    );
  }

  return (
    <figure
      className="relative h-[260px]"
      aria-label={`Price history in ${currency}, from ${formatDate(prices[0]?.date ?? null)} to ${formatDate(prices.at(-1)?.date ?? null)}.`}
    >
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/30 backdrop-blur-[7px]">
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.2} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
          <XAxis
            dataKey="date"
            axisLine={false}
            tickLine={false}
            minTickGap={36}
            tickFormatter={(value: string) =>
              new Intl.DateTimeFormat("nb-NO", { month: "short" }).format(parseDate(value))
            }
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={62}
            domain={["auto", "auto"]}
            tickFormatter={(value: number) =>
              formatCurrency(value, currency, value > 100 ? 0 : 2)
            }
          />
          <Tooltip
            cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 4" }}
            content={({ active, payload, label }) => (
              <ChartTooltip
                active={active}
                payload={payload as never}
                label={label}
                labelFormatter={() => formatDate(String(label), { month: "long", year: "numeric", day: "numeric" })}
                valueFormatter={(value) => formatCurrency(value, currency, 2)}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="close"
            name="Close"
            stroke="var(--chart-1)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            isAnimationActive={!reducedMotion}
            animationDuration={900}
            activeDot={{ r: 3, stroke: "var(--card)", strokeWidth: 2, fill: "var(--chart-1)" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </figure>
  );
}

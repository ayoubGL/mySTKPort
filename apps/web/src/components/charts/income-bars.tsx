"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { usePrivacy } from "@/providers/privacy-provider";
import type { PortfolioSummary } from "@/lib/api";
import { formatMonthLabel, formatNOK, parseNumber } from "@/lib/utils";

export function IncomeBars({
  months,
  height = 220,
}: {
  months: PortfolioSummary["income_by_month"];
  height?: number;
}) {
  const gradientId = `income-bar-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();
  const data = months.map((month) => ({
    month: month.month,
    label: formatMonthLabel(month.month),
    amount: parseNumber(month.amount_nok),
  }));
  const latest = data.at(-1)?.month;

  if (data.every((item) => item.amount === 0)) {
    return (
      <div
        className="flex items-center justify-center text-center text-[12px] leading-relaxed text-muted"
        style={{ height }}
      >
        Recorded dividends will appear here month by month.
      </div>
    );
  }

  return (
    <figure className="relative" style={{ height }} aria-label="Dividend income received by month">
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/40 backdrop-blur-[6px]">
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="24%">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.95} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            interval="preserveStartEnd"
            tick={{ fontSize: 10 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={48}
            tickFormatter={(value: number) => formatNOK(value, { decimals: 0, compact: true })}
          />
          <Tooltip
            cursor={{ fill: "color-mix(in srgb, var(--accent) 5%, transparent)" }}
            content={({ active, payload, label }) => (
              <ChartTooltip active={active} payload={payload as never} label={label} />
            )}
          />
          <Bar
            dataKey="amount"
            name="Dividends received"
            radius={[5, 5, 2, 2]}
            isAnimationActive={!reducedMotion}
            animationDuration={800}
          >
            {data.map((entry) => (
              <Cell
                key={entry.month}
                fill={entry.month === latest ? "var(--accent)" : `url(#${gradientId})`}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import type { DividendsPage } from "@/lib/api";
import { formatNOK, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

export function IncomeYearChart({ years }: { years: DividendsPage["income_by_year"] }) {
  const gradientId = `income-year-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();
  const firstNonZero = years.findIndex((year) => parseNumber(year.amount_nok) > 0);
  const visible = years.slice(firstNonZero >= 0 ? firstNonZero : 0);
  const data = visible.map((year) => ({
    year: String(year.year),
    amount: parseNumber(year.amount_nok),
    complete: year.complete,
  }));

  if (!data.length || data.every((entry) => entry.amount === 0)) {
    return (
      <div className="flex h-[180px] items-center justify-center text-center text-[11.5px] text-muted">
        Yearly history appears after dividends are recorded.
      </div>
    );
  }

  return (
    <figure className="relative h-[190px]" aria-label="Dividends received by calendar year">
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/35 backdrop-blur-[6px]">
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.95} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.42} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
          <XAxis dataKey="year" axisLine={false} tickLine={false} tick={{ fontSize: 10 }} />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={50}
            tickFormatter={(value: number) => formatNOK(value, { decimals: 0, compact: true })}
          />
          <Tooltip
            cursor={{ fill: "color-mix(in srgb, var(--accent) 5%, transparent)" }}
            content={({ active, payload, label }) => (
              <ChartTooltip active={active} payload={payload as never} label={label} />
            )}
          />
          <Bar dataKey="amount" name="Dividends received" radius={[5, 5, 2, 2]} isAnimationActive={!reducedMotion}>
            {data.map((entry) => (
              <Cell
                key={entry.year}
                fill={entry.complete ? `url(#${gradientId})` : "color-mix(in srgb, var(--chart-1) 33%, transparent)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

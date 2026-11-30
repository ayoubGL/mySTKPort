"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import type { DividendEntry } from "@/lib/api";
import { formatCurrency, parseDate, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

export function DividendHistoryChart({ dividends }: { dividends: DividendEntry[] }) {
  const gradientId = `dividend-fill-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();
  const data = [...dividends]
    .sort((a, b) => a.ex_date.localeCompare(b.ex_date))
    .slice(-16)
    .map((entry) => ({
      date: entry.ex_date,
      amount: parseNumber(entry.amount_per_share),
      status: entry.status,
      label: new Intl.DateTimeFormat("nb-NO", { month: "short", year: "2-digit" }).format(
        parseDate(entry.ex_date),
      ),
      currency: entry.currency,
    }));
  const currency = dividends[0]?.currency ?? "NOK";

  if (!data.length) {
    return (
      <div className="flex h-[210px] items-center justify-center text-center text-[12px] leading-relaxed text-muted">
        No dividend history is stored. Import a broker export or refresh provider data.
      </div>
    );
  }

  return (
    <figure className="relative h-[210px]" aria-label="Dividend per share history">
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/35 backdrop-blur-[6px]">
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.93} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.5} />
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
            width={56}
            tickFormatter={(value: number) => formatCurrency(value, currency, 2)}
          />
          <Tooltip
            cursor={{ fill: "color-mix(in srgb, var(--accent) 5%, transparent)" }}
            content={({ active, payload, label }) => (
              <ChartTooltip
                active={active}
                payload={payload as never}
                label={label}
                valueFormatter={(value) => formatCurrency(value, currency, 2)}
              />
            )}
          />
          <Bar
            dataKey="amount"
            name="Dividend per share"
            radius={[5, 5, 2, 2]}
            isAnimationActive={!reducedMotion}
            animationDuration={750}
          >
            {data.map((entry, index) => (
              <Cell
                key={`${entry.date}-${index}`}
                fill={
                  entry.status === "PAID"
                    ? `url(#${gradientId})`
                    : "color-mix(in srgb, var(--chart-1) 28%, transparent)"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}

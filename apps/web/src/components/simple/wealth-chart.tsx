"use client";

import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import type { MoneyMonth } from "@/lib/simple-api";
import { usePrivacy } from "@/providers/privacy-provider";
import { formatMonthLabel, formatNOK, parseNumber } from "@/lib/utils";

export function WealthChart({ months, height = 240 }: { months: MoneyMonth[]; height?: number }) {
  const id = useId().replaceAll(":", "");
  const { hidden } = usePrivacy();
  const data = months.map((m) => ({
    month: m.month,
    investments: parseNumber(m.investments),
    savings: Math.max(0, parseNumber(m.cash_savings)),
    wealth: parseNumber(m.wealth),
  }));

  if (data.length < 2) {
    return (
      <div className="flex items-center justify-center text-[12px] text-muted" style={{ height }}>
        Your wealth line appears after two months.
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`inv-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.04} />
            </linearGradient>
            <linearGradient id={`sav-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10.5, fill: "var(--muted-2)" }}
            tickFormatter={(value: string) => formatMonthLabel(value)}
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={hidden ? 8 : 56}
            tick={{ fontSize: 10.5, fill: "var(--muted-2)" }}
            tickFormatter={(value: number) => (hidden ? "" : formatNOK(value, { compact: true }))}
          />
          <Tooltip
            cursor={{ stroke: "var(--border-strong)" }}
            content={
              <ChartTooltip
                labelFormatter={(label) => formatMonthLabel(String(label))}
                valueFormatter={(value) => formatNOK(value, { decimals: 0 })}
              />
            }
          />
          <Area
            type="monotone"
            dataKey="savings"
            name="Savings"
            stackId="w"
            stroke="var(--chart-3)"
            strokeWidth={1.8}
            fill={`url(#sav-${id})`}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="investments"
            name="Investments"
            stackId="w"
            stroke="var(--chart-1)"
            strokeWidth={2}
            fill={`url(#inv-${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

"use client";

import { useId, useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { Segmented } from "@/components/ui/segmented";
import { usePrivacy } from "@/providers/privacy-provider";
import type { PortfolioSummary } from "@/lib/api";
import { formatDate, formatNOK, parseDate, parseNumber } from "@/lib/utils";

type Range = "6m" | "1y" | "all";

export function GrowthChart({ timeline }: { timeline: PortfolioSummary["timeline"] }) {
  const [range, setRange] = useState<Range>("all");
  const gradientId = `growth-fill-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();

  const data = useMemo(() => {
    const points = timeline.map((point) => ({
      date: point.date,
      value: parseNumber(point.total_value_nok),
      contributions: parseNumber(point.contributions_nok),
    }));
    if (range === "all") return points;
    const count = range === "6m" ? 7 : 13;
    return points.slice(-count);
  }, [range, timeline]);

  if (timeline.length < 2) {
    return (
      <div className="flex h-[270px] items-center justify-center text-[12px] text-muted">
        Growth appears after the first monthly snapshot.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-4 text-[10.5px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-accent" /> Portfolio value
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full border-t border-dashed border-muted-2" />{" "}
            Contributions
          </span>
        </div>
        <Segmented<Range>
          value={range}
          onChange={setRange}
          size="sm"
          options={[
            { value: "6m", label: "6M" },
            { value: "1y", label: "1Y" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      <figure className="relative h-[264px]" aria-label="Portfolio value versus cumulative contributions">
        {hidden ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/30 backdrop-blur-[7px]">
            <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Amounts hidden
            </span>
          </div>
        ) : null}
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
            <XAxis
              dataKey="date"
              axisLine={false}
              tickLine={false}
              minTickGap={30}
              tickFormatter={(value: string) =>
                new Intl.DateTimeFormat("nb-NO", { month: "short" }).format(parseDate(value))
              }
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={52}
              tickFormatter={(value: number) => formatNOK(value, { decimals: 0, compact: true })}
            />
            <Tooltip
              cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 4" }}
              content={({ active, payload, label }) => (
                <ChartTooltip
                  active={active}
                  payload={payload as never}
                  label={label}
                  labelFormatter={() => formatDate(String(label), { month: "long", year: "numeric" })}
                />
              )}
            />
            <Area
              type="monotone"
              dataKey="value"
              name="Portfolio value"
              stroke="var(--chart-1)"
              strokeWidth={2.2}
              fill={`url(#${gradientId})`}
              isAnimationActive={!reducedMotion}
              animationDuration={950}
              activeDot={{ r: 3, strokeWidth: 2, stroke: "var(--card)", fill: "var(--chart-1)" }}
            />
            <Line
              type="monotone"
              dataKey="contributions"
              name="Contributions"
              stroke="var(--muted-2)"
              strokeWidth={1.3}
              strokeDasharray="4 5"
              dot={false}
              isAnimationActive={!reducedMotion}
              animationDuration={1050}
            />
          </AreaChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}

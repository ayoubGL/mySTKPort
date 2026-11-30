"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { FanChart as FanChartData } from "@/lib/api";
import { formatNOK, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

export function FanChart({
  bands,
  goalValue,
  showContributions = true,
  height = 330,
}: {
  bands: FanChartData["bands"];
  goalValue?: number | null;
  showContributions?: boolean;
  height?: number;
}) {
  const gradientId = `fan-band-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();
  const startYear = new Date().getFullYear();
  const data = bands.map((band) => ({
    year: band.year,
    label: String(startYear + band.year),
    p10: parseNumber(band.p10_nok),
    p50: parseNumber(band.p50_nok),
    p90: parseNumber(band.p90_nok),
    band: Math.max(0, parseNumber(band.p90_nok) - parseNumber(band.p10_nok)),
    contributions: parseNumber(band.contributions_nok),
  }));

  if (data.length < 2) {
    return (
      <div
        className="flex items-center justify-center text-center text-[12px] text-muted"
        style={{ height }}
      >
        The fan chart needs a benchmark with enough history.
      </div>
    );
  }

  return (
    <figure
      className="relative"
      style={{ height }}
      aria-label={`Scenario fan: median portfolio value after ${data.at(-1)?.year ?? 0} years is ${formatNOK(data.at(-1)?.p50 ?? 0)}, with an 80% simulated band from ${formatNOK(data.at(-1)?.p10 ?? 0)} to ${formatNOK(data.at(-1)?.p90 ?? 0)}.`}
    >
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/35 backdrop-blur-[7px]">
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-accent/15" /> P10–P90 scenario band
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-accent" /> Median
        </span>
        {showContributions ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full border-t border-dashed border-muted-2" />{" "}
            Contributions
          </span>
        ) : null}
        {goalValue ? (
          <span className="inline-flex items-center gap-1.5 text-gold">
            <span className="h-0.5 w-4 rounded-full border-t border-dashed border-gold" /> Goal
            capital (implied)
          </span>
        ) : null}
      </div>
      <div style={{ height: height - 24 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.16} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--grid)" strokeDasharray="2 5" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              minTickGap={28}
              tick={{ fontSize: 10 }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={55}
              tickFormatter={(value: number) => formatNOK(value, { decimals: 0, compact: true })}
            />
            <Tooltip
              cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 4" }}
              content={({ active, payload }) => {
                if (!active || !payload?.[0]) return null;
                const item = data.find((entry) => entry.label === payload[0]?.payload?.label);
                if (!item) return null;
                return (
                  <div className="rounded-xl border border-border bg-card px-3 py-2.5 text-[11px] shadow-float">
                    <div className="mb-1.5 text-[9.5px] font-medium uppercase tracking-[0.08em] text-muted-2">
                      {item.label} · scenario
                    </div>
                    <div className="space-y-1">
                      <TooltipRow label="P90" value={item.p90} />
                      <TooltipRow label="Median" value={item.p50} strong />
                      <TooltipRow label="P10" value={item.p10} />
                      <TooltipRow label="Contributions" value={item.contributions} muted />
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="p10"
              stackId="band"
              stroke="none"
              fill="transparent"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="band"
              stackId="band"
              stroke="none"
              fill={`url(#${gradientId})`}
              isAnimationActive={!reducedMotion}
              animationDuration={800}
            />
            <Line
              type="monotone"
              dataKey="p50"
              name="Median"
              stroke="var(--chart-1)"
              strokeWidth={2.2}
              dot={false}
              isAnimationActive={!reducedMotion}
              animationDuration={900}
            />
            {showContributions ? (
              <Line
                type="monotone"
                dataKey="contributions"
                name="Contributions"
                stroke="var(--muted-2)"
                strokeWidth={1.3}
                strokeDasharray="4 5"
                dot={false}
                isAnimationActive={false}
              />
            ) : null}
            {goalValue ? (
              <ReferenceLine
                y={goalValue}
                stroke="var(--gold)"
                strokeDasharray="4 5"
                strokeOpacity={0.75}
                ifOverflow="extendDomain"
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function TooltipRow({
  label,
  value,
  strong = false,
  muted = false,
}: {
  label: string;
  value: number;
  strong?: boolean;
  muted?: boolean;
}) {
  const { hidden } = usePrivacy();
  return (
    <div className="flex items-center justify-between gap-5">
      <span className={muted ? "text-muted-2" : "text-muted"}>{label}</span>
      <span
        className={
          strong
            ? "numeric font-semibold text-foreground"
            : muted
              ? "numeric text-muted-2"
              : "numeric text-foreground-soft"
        }
      >
        {hidden ? "••••" : formatNOK(value, { decimals: 0 })}
      </span>
    </div>
  );
}

"use client";

import { useId } from "react";
import { useReducedMotion } from "motion/react";
import { Area, AreaChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { usePrivacy } from "@/providers/privacy-provider";
import type { PortfolioSummary } from "@/lib/api";
import { formatDate, formatNOK, parseNumber } from "@/lib/utils";

type Timeline = PortfolioSummary["timeline"];

export function HeroChart({ timeline }: { timeline: Timeline }) {
  const gradientId = `hero-fill-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();

  const data = timeline.map((point) => ({
    date: point.date,
    label: formatDate(point.date, { month: "short", year: "numeric" }),
    value: parseNumber(point.total_value_nok),
    contributions: parseNumber(point.contributions_nok),
  }));

  if (data.length < 2) return null;

  return (
    <figure className="relative h-full w-full" aria-label="Portfolio value and cumulative contributions over time">
      {hidden ? (
        <div className="absolute inset-0 z-20 flex items-end justify-end rounded-xl">
          <span className="mb-2 rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-[9px] uppercase tracking-[0.14em] text-white/65">
            Amounts hidden
          </span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a8e6c9" stopOpacity={0.26} />
              <stop offset="100%" stopColor="#a8e6c9" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="date" hide />
          <YAxis hide domain={["dataMin - 2000", "dataMax + 1000"]} />
          <Tooltip
            cursor={{ stroke: "rgba(255,255,255,0.16)", strokeDasharray: "3 4" }}
            content={({ active, payload, label }) => (
              <ChartTooltip
                active={active}
                payload={payload as never}
                label={label}
                labelFormatter={() => data.find((item) => item.date === label)?.label ?? ""}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="value"
            name="Portfolio value"
            stroke="#b8edcf"
            strokeWidth={2.2}
            fill={`url(#${gradientId})`}
            isAnimationActive={!reducedMotion}
            animationDuration={1100}
            animationEasing="ease-out"
            activeDot={{ r: 3, fill: "#d9f6e6", stroke: "#0f372b", strokeWidth: 2 }}
          />
          <Line
            type="monotone"
            dataKey="contributions"
            name="Contributions"
            stroke="rgba(245,243,233,0.38)"
            strokeWidth={1.3}
            strokeDasharray="3 5"
            dot={false}
            isAnimationActive={!reducedMotion}
            animationDuration={1300}
          />
        </AreaChart>
      </ResponsiveContainer>
      <figcaption className="sr-only">
        Latest value {formatNOK(parseNumber(timeline.at(-1)?.total_value_nok), { decimals: 0 })},
        cumulative contributions{" "}
        {formatNOK(parseNumber(timeline.at(-1)?.contributions_nok), { decimals: 0 })}.
      </figcaption>
    </figure>
  );
}

"use client";

import { useId, useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Segmented } from "@/components/ui/segmented";
import type { HistorySnapshot } from "@/lib/api";
import { formatDate, formatNOK, parseDate, parseNumber } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

type Range = "1y" | "all";

export function HistoryValueChart({
  snapshots,
  selectedDate,
  onSelectDate,
}: {
  snapshots: HistorySnapshot[];
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}) {
  const [range, setRange] = useState<Range>("all");
  const gradientId = `history-fill-${useId().replaceAll(":", "")}`;
  const reducedMotion = useReducedMotion();
  const { hidden } = usePrivacy();

  const data = useMemo(() => {
    const points = snapshots.map((snapshot) => ({
      date: snapshot.as_of.slice(0, 10),
      value: parseNumber(snapshot.total_value_nok),
      cash: parseNumber(snapshot.cash_nok),
      kind: snapshot.kind,
    }));
    if (range === "all") return points;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 1);
    return points.filter((point) => parseDate(point.date) >= cutoff);
  }, [range, snapshots]);

  if (snapshots.length < 2) {
    return (
      <div className="flex h-[280px] items-center justify-center text-center text-[11.5px] leading-relaxed text-muted">
        The portfolio line appears after the first two snapshots.
      </div>
    );
  }

  const nearest = data.reduce<(typeof data)[number] | null>((best, point) => {
    if (!selectedDate) return best;
    if (point.date === selectedDate) return point;
    if (!best) return point;
    return Math.abs(parseDate(point.date).getTime() - parseDate(selectedDate).getTime()) <
      Math.abs(parseDate(best.date).getTime() - parseDate(selectedDate).getTime())
      ? point
      : best;
  }, null);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-4 text-[10px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-accent" /> Recorded value
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full border border-muted-2 bg-card" /> Snapshot
          </span>
        </div>
        <Segmented<Range>
          value={range}
          onChange={setRange}
          size="sm"
          options={[
            { value: "1y", label: "1Y" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      <figure className="relative h-[255px]" aria-label="Recorded portfolio value over time">
        {hidden ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-card/30 backdrop-blur-[7px]">
            <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">
              Amounts hidden
            </span>
          </div>
        ) : null}
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
            onClick={(state) => {
              const label = state?.activeLabel;
              if (typeof label === "string") onSelectDate(label);
            }}
          >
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
                new Intl.DateTimeFormat("nb-NO", {
                  month: "short",
                  year: range === "all" ? "2-digit" : undefined,
                }).format(parseDate(value))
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
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0]?.payload as (typeof data)[number] | undefined;
                if (!point) return null;
                return (
                  <div className="rounded-xl border border-border bg-card px-3 py-2.5 shadow-float">
                    <div className="text-[9.5px] uppercase tracking-[0.08em] text-muted-2">
                      {point.kind === "MONTHLY" ? "Monthly snapshot" : "Event snapshot"}
                    </div>
                    <div className="mt-1 text-[11px] font-medium text-foreground">
                      {formatDate(String(label), { month: "long", year: "numeric" })}
                    </div>
                    <div className="numeric mt-1 text-[11px] text-foreground-soft">
                      {hidden ? "••••" : formatNOK(point.value, { decimals: 0 })}
                    </div>
                    <div className="mt-0.5 text-[9px] text-muted">
                      Cash {hidden ? "••••" : formatNOK(point.cash, { decimals: 0 })}
                    </div>
                  </div>
                );
              }}
            />
            {nearest ? (
              <ReferenceLine
                x={nearest.date}
                stroke="var(--accent)"
                strokeDasharray="3 4"
                strokeOpacity={0.5}
              />
            ) : null}
            <Area
              type="monotone"
              dataKey="value"
              name="Recorded value"
              stroke="var(--chart-1)"
              strokeWidth={2.2}
              fill={`url(#${gradientId})`}
              isAnimationActive={!reducedMotion}
              animationDuration={900}
              dot={{ r: 1.4, strokeWidth: 1, stroke: "var(--muted-2)", fill: "var(--card)" }}
              activeDot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)", fill: "var(--chart-1)" }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </figure>
      <p className="mt-2 px-1 text-[9px] leading-relaxed text-muted-2">
        Click the chart or a snapshot to reconstruct that date. No values are interpolated between
        records.
      </p>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { Segmented } from "@/components/ui/segmented";
import type { PortfolioSummary } from "@/lib/api";
import { formatPercent, parseNumber, titleCase } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

type View = "sector" | "holding";

const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
];

export function AllocationDonut({ summary }: { summary: PortfolioSummary }) {
  const [view, setView] = useState<View>("sector");
  const { hidden } = usePrivacy();

  const slices = useMemo(() => {
    const source =
      view === "sector"
        ? summary.sector_weights
        : Object.fromEntries(
            summary.holdings.map((holding) => [holding.ticker, holding.weight]),
          );
    const entries = Object.entries(source)
      .map(([label, weight]) => ({ label: titleCase(label), weight: parseNumber(weight) }))
      .sort((a, b) => b.weight - a.weight);
    const significant = entries.filter((entry) => entry.weight >= 0.02);
    const small = entries.filter((entry) => entry.weight < 0.02);
    if (small.length > 0) {
      significant.push({
        label: "Other",
        weight: small.reduce((total, entry) => total + entry.weight, 0),
      });
    }
    return significant.map((entry, index) => ({
      ...entry,
      fill: COLORS[index % COLORS.length] ?? "var(--chart-1)",
    }));
  }, [summary.holdings, summary.sector_weights, view]);

  const top = slices[0];

  if (slices.length === 0) {
    return (
      <p className="py-12 text-center text-[12px] text-muted">
        Allocation appears once you hold something.
      </p>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] text-muted">Share of invested value</p>
        <Segmented<View>
          value={view}
          onChange={setView}
          size="sm"
          options={[
            { value: "sector", label: "Sector" },
            { value: "holding", label: "Holding" },
          ]}
        />
      </div>
      <div className="grid items-center gap-3 sm:grid-cols-[170px_1fr]">
        <figure
          className="relative mx-auto h-[168px] w-[168px]"
          aria-label={`Allocation by ${view}. Largest is ${top?.label ?? "unknown"} at ${formatPercent(top?.weight ?? 0)}.`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={slices}
                dataKey="weight"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={55}
                outerRadius={78}
                paddingAngle={2.5}
                strokeWidth={0}
                cornerRadius={4}
              >
                {slices.map((entry) => (
                  <Cell key={entry.label} fill={entry.fill} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.[0]) return null;
                  const item = payload[0].payload as { label: string; weight: number };
                  return (
                    <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] shadow-float">
                      <span className="text-muted">{item.label}</span>{" "}
                      <span className="numeric font-medium text-foreground">
                        {formatPercent(item.weight)}
                      </span>
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-2">
              Largest
            </span>
            <span className="mt-0.5 max-w-[88px] truncate text-[13px] font-semibold tracking-[-0.02em] text-foreground">
              {top?.label}
            </span>
            <span className="numeric mt-0.5 text-[11px] text-muted">
              {formatPercent(top?.weight ?? 0)}
            </span>
          </div>
        </figure>
        <div className="space-y-1.5">
          {slices.slice(0, 6).map((slice) => (
            <div
              key={slice.label}
              className="flex items-center gap-2 text-[11px] leading-tight"
            >
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: slice.fill }}
              />
              <span className="min-w-0 flex-1 truncate text-muted">{slice.label}</span>
              <span className="numeric font-medium text-foreground-soft">
                {formatPercent(slice.weight, { decimals: 1 })}
              </span>
            </div>
          ))}
          {summary.cash_weight && parseNumber(summary.cash_weight) > 0 ? (
            <div className="flex items-center gap-2 border-t border-border pt-1.5 text-[10.5px] text-muted-2">
              <span className="size-1.5 shrink-0 rounded-full border border-border-strong" />
              <span className="flex-1">
                Cash held {hidden ? "" : `· ${formatPercent(summary.cash_weight)} of total`}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

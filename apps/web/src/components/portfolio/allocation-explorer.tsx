"use client";

import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { Segmented } from "@/components/ui/segmented";
import type { PortfolioSummary } from "@/lib/api";
import { formatPercent, parseNumber, titleCase } from "@/lib/utils";
import { usePrivacy } from "@/providers/privacy-provider";

type Dimension = "holding" | "sector" | "country" | "currency";

const COLORS = [
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-2)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--muted-2)",
];

export function AllocationExplorer({ summary }: { summary: PortfolioSummary }) {
  const [dimension, setDimension] = useState<Dimension>("sector");
  const { hidden } = usePrivacy();

  const data = useMemo(() => {
    const groups = new Map<string, number>();
    for (const holding of summary.holdings) {
      const label =
        dimension === "holding"
          ? holding.name
          : dimension === "sector"
            ? holding.sector ?? "Unclassified"
            : dimension === "country"
              ? holding.country ?? "Unknown"
              : holding.currency;
      groups.set(label, (groups.get(label) ?? 0) + parseNumber(holding.market_value_nok));
    }
    const invested = [...groups.values()].reduce((total, value) => total + value, 0);
    const entries = [...groups.entries()]
      .map(([label, value]) => ({
        label: dimension === "holding" ? titleCase(label) : label,
        value,
        weight: invested > 0 ? value / invested : 0,
      }))
      .sort((a, b) => b.value - a.value);
    const major = entries.filter((entry) => entry.weight >= 0.025);
    const minor = entries.filter((entry) => entry.weight < 0.025);
    if (minor.length) {
      const other = minor.reduce((total, entry) => total + entry.value, 0);
      major.push({
        label: "Other",
        value: other,
        weight: invested > 0 ? other / invested : 0,
      });
    }
    return major.map((entry, index) => ({
      ...entry,
      fill: COLORS[index % COLORS.length] ?? "var(--chart-1)",
    }));
  }, [dimension, summary.holdings]);

  const top = data[0];

  return (
    <section className="h-full rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Allocation
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">Look through the portfolio by exposure</p>
        </div>
        <Segmented<Dimension>
          value={dimension}
          onChange={setDimension}
          size="sm"
          options={[
            { value: "sector", label: "Sector" },
            { value: "holding", label: "Holding" },
            { value: "country", label: "Country" },
            { value: "currency", label: "Currency" },
          ]}
        />
      </div>

      {data.length === 0 ? (
        <p className="py-14 text-center text-[12px] text-muted">No holdings to allocate yet.</p>
      ) : (
        <div className="mt-5 grid items-center gap-6 sm:grid-cols-[210px_1fr]">
          <figure
            className="relative mx-auto h-[205px] w-[205px]"
            aria-label={`${dimension} allocation. Largest is ${top?.label ?? "unknown"} at ${formatPercent(top?.weight ?? 0)}.`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={66}
                  outerRadius={98}
                  paddingAngle={2.5}
                  cornerRadius={4}
                  strokeWidth={0}
                >
                  {data.map((entry) => (
                    <Cell key={entry.label} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.[0]) return null;
                    const item = payload[0].payload as {
                      label: string;
                      weight: number;
                      value: number;
                    };
                    return (
                      <div className="rounded-xl border border-border bg-card px-3 py-2 text-[11px] shadow-float">
                        <div className="font-medium text-foreground">{item.label}</div>
                        <div className="numeric mt-0.5 text-muted">
                          {formatPercent(item.weight)} ·{" "}
                          {hidden
                            ? "••••"
                            : new Intl.NumberFormat("nb-NO", {
                                style: "currency",
                                currency: "NOK",
                                maximumFractionDigits: 0,
                              }).format(item.value)}
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[9px] font-semibold uppercase tracking-[0.13em] text-muted-2">
                Largest
              </span>
              <span className="mt-1 max-w-[120px] truncate text-[13px] font-semibold tracking-[-0.02em] text-foreground">
                {top?.label}
              </span>
              <span className="numeric mt-0.5 text-[11px] text-muted">
                {formatPercent(top?.weight ?? 0)}
              </span>
            </div>
          </figure>

          <div className="min-w-0 space-y-2.5">
            {data.slice(0, 7).map((entry) => (
              <div key={entry.label} className="min-w-0">
                <div className="flex items-center gap-2 text-[11px]">
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: entry.fill }}
                  />
                  <span className="min-w-0 flex-1 truncate text-muted">{entry.label}</span>
                  <span className="numeric shrink-0 font-medium text-foreground-soft">
                    {formatPercent(entry.weight, { decimals: 1 })}
                  </span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/[0.055]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      backgroundColor: entry.fill,
                      width: `${Math.max(2, entry.weight * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
            {Number(summary.cash_weight) > 0 ? (
              <div className="flex items-center gap-2 border-t border-border pt-2 text-[10.5px] text-muted-2">
                <span className="size-1.5 shrink-0 rounded-full border border-border-strong" />
                <span className="flex-1">Cash</span>
                <span className="numeric">{formatPercent(summary.cash_weight)}</span>
              </div>
            ) : null}
          </div>
        </div>
      )}
      <p className="mt-5 border-t border-border pt-3 text-[10px] leading-relaxed text-muted-2">
        Weights are share of invested value. Cash is shown separately; it is{" "}
        {formatPercent(summary.cash_weight)} of the total portfolio.
      </p>
    </section>
  );
}

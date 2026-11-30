"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import type { Holding, PortfolioSummary } from "@/lib/api";
import { cn } from "@/lib/utils";

const AVATAR_COLORS = [
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-2)",
  "var(--chart-6)",
  "var(--chart-7)",
];

function tickerHash(value: string): number {
  return [...value].reduce((total, char) => total + char.charCodeAt(0), 0);
}

export function HoldingAvatar({ ticker, className }: { ticker: string; className?: string }) {
  const color = AVATAR_COLORS[tickerHash(ticker) % AVATAR_COLORS.length];
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8.5 shrink-0 items-center justify-center rounded-[10px] text-[10px] font-semibold tracking-[-0.02em]",
        className,
      )}
      style={{
        color,
        backgroundColor: `color-mix(in srgb, ${color} 13%, transparent)`,
        border: `1px solid color-mix(in srgb, ${color} 16%, transparent)`,
      }}
    >
      {ticker.replace(".OL", "").replace(".SW", "").slice(0, 2)}
    </span>
  );
}

function HoldingRow({ holding }: { holding: Holding }) {
  return (
    <tr className="group transition-colors hover:bg-surface/75">
      <td className="py-2.5 pl-4 pr-2 sm:pl-6">
        <Link href="/portfolio" className="flex min-w-0 items-center gap-2.5">
          <HoldingAvatar ticker={holding.ticker} />
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-semibold tracking-[-0.01em] text-foreground">
              {holding.name}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted">
              {holding.ticker}
              <span className="size-0.5 rounded-full bg-muted-2" />
              {holding.sector ?? "Unclassified"}
            </span>
          </span>
        </Link>
      </td>
      <td className="hidden px-2 py-2.5 text-right sm:table-cell">
        <Money
          value={holding.market_value_nok}
          decimals={0}
          className="text-[12px] font-medium text-foreground-soft"
        />
      </td>
      <td className="px-2 py-2.5 text-right">
        <Percent
          value={holding.weight}
          className="text-[11.5px] font-medium text-foreground-soft"
        />
      </td>
      <td className="hidden px-2 py-2.5 text-right lg:table-cell">
        <Money
          value={holding.income_ttm_nok}
          decimals={0}
          className="text-[11.5px] text-muted"
        />
      </td>
      <td className="py-2.5 pl-2 pr-4 text-right sm:pr-6">
        <HealthBadge status={holding.health_status} score={holding.health_score} />
      </td>
    </tr>
  );
}

export function HoldingsPreview({ summary }: { summary: PortfolioSummary }) {
  const top = summary.holdings.slice(0, 7);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-card border border-border bg-card shadow-soft">
      <div className="flex items-start justify-between gap-4 px-5 py-4.5 sm:px-6">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Holdings
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            Ranked by value · health from latest fundamentals
          </p>
        </div>
        <Link
          href="/portfolio"
          className="focus-ring group inline-flex items-center gap-1 rounded-full pt-0.5 text-[11px] font-medium text-accent"
        >
          View all
          <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>
      <div className="-mt-1 flex-1 overflow-x-auto">
        <table className="w-full min-w-[430px]">
          <thead>
            <tr className="border-b border-border text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
              <th className="pl-4 pb-2 text-left font-semibold sm:pl-6">Holding</th>
              <th className="hidden px-2 pb-2 text-right font-semibold sm:table-cell">Value</th>
              <th className="px-2 pb-2 text-right font-semibold">Weight</th>
              <th className="hidden px-2 pb-2 text-right font-semibold lg:table-cell">Income</th>
              <th className="pr-4 pb-2 text-right font-semibold sm:pr-6">Health</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/75">
            {top.map((holding) => (
              <HoldingRow key={holding.instrument_id} holding={holding} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-border px-5 py-3 text-[10.5px] text-muted sm:px-6">
        <span>
          {summary.holdings.length} holdings
          {summary.cash_weight && Number(summary.cash_weight) > 0
            ? ` · ${(Number(summary.cash_weight) * 100).toFixed(1)}% cash`
            : ""}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-healthy" />
          Largest: {summary.largest_ticker ?? "—"} ·{" "}
          {((Number(summary.largest_weight) || 0) * 100).toFixed(1)}%
        </span>
      </div>
    </div>
  );
}

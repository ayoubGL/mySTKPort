"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { HoldingAvatar } from "@/components/overview/holdings-preview";
import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import { Input, Select } from "@/components/ui/input";
import type { Holding, PortfolioSummary } from "@/lib/api";
import { cn, formatShares, parseNumber } from "@/lib/utils";

type SortKey = "value" | "weight" | "income" | "yield" | "health" | "name";
type SortDirection = "asc" | "desc";

const healthOrder: Record<string, number> = {
  HEALTHY: 3,
  WATCH: 2,
  RED_FLAG: 1,
  INSUFFICIENT_DATA: 0,
};

export function HoldingsTable({ summary }: { summary: PortfolioSummary }) {
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("all");
  const [sort, setSort] = useState<SortKey>("value");
  const [direction, setDirection] = useState<SortDirection>("desc");

  const sectors = useMemo(
    () =>
      [...new Set(summary.holdings.map((holding) => holding.sector ?? "Unclassified"))].sort(),
    [summary.holdings],
  );

  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = summary.holdings.filter((holding) => {
      const matchesQuery =
        !normalized ||
        holding.ticker.toLowerCase().includes(normalized) ||
        holding.name.toLowerCase().includes(normalized);
      const matchesSector = sector === "all" || (holding.sector ?? "Unclassified") === sector;
      return matchesQuery && matchesSector;
    });
    return [...filtered].sort((a, b) => {
      let comparison = 0;
      if (sort === "name") comparison = a.name.localeCompare(b.name);
      else if (sort === "health")
        comparison = (healthOrder[a.health_status] ?? 0) - (healthOrder[b.health_status] ?? 0);
      else if (sort === "yield")
        comparison = parseNumber(a.yield_on_cost) - parseNumber(b.yield_on_cost);
      else if (sort === "income")
        comparison = parseNumber(a.income_ttm_nok) - parseNumber(b.income_ttm_nok);
      else if (sort === "weight")
        comparison = parseNumber(a.weight) - parseNumber(b.weight);
      else comparison = parseNumber(a.market_value_nok) - parseNumber(b.market_value_nok);
      return direction === "asc" ? comparison : -comparison;
    });
  }, [direction, query, sector, sort, summary.holdings]);

  const changeSort = (key: SortKey) => {
    if (sort === key) {
      setDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSort(key);
      setDirection(key === "name" ? "asc" : "desc");
    }
  };

  const renderSortButton = (label: string, field: SortKey) => (
    <button
      type="button"
      onClick={() => changeSort(field)}
      className={cn(
        "focus-ring inline-flex items-center gap-1 rounded text-[9px] font-semibold uppercase tracking-[0.1em] transition-colors hover:text-foreground",
        sort === field ? "text-foreground" : "text-muted-2",
      )}
    >
      {label}
      {sort === field ? (
        direction === "asc" ? (
          <ArrowUp className="size-2.5" />
        ) : (
          <ArrowDown className="size-2.5" />
        )
      ) : (
        <ArrowUpDown className="size-2.5 opacity-50" />
      )}
    </button>
  );

  return (
    <section className="overflow-hidden rounded-card border border-border bg-card shadow-soft">
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
            Holdings
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            {rows.length} of {summary.holdings.length} positions shown
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-2" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search holdings"
              className="h-8.5 w-full rounded-full pl-8.5 text-[12px] sm:w-[180px]"
              aria-label="Search holdings"
            />
          </label>
          <div className="relative">
            <SlidersHorizontal className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-2" />
            <Select
              value={sector}
              onChange={(event) => setSector(event.target.value)}
              className="h-8.5 w-full rounded-full pl-8.5 pr-8 text-[12px] sm:w-[160px]"
              aria-label="Filter by sector"
            >
              <option value="all">All sectors</option>
              {sectors.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead>
            <tr className="border-b border-border bg-surface/50">
              <th className="px-4 py-2.5 text-left sm:px-6">
                {renderSortButton("Holding", "name")}
              </th>
              <th className="px-2 py-2.5 text-right">
                <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                  Quantity
                </span>
              </th>
              <th className="px-2 py-2.5 text-right">
                <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                  Price
                </span>
              </th>
              <th className="px-2 py-2.5 text-right">
                {renderSortButton("Value", "value")}
              </th>
              <th className="px-2 py-2.5 text-right">
                {renderSortButton("Weight", "weight")}
              </th>
              <th className="px-2 py-2.5 text-right">
                {renderSortButton("P/L", "value")}
              </th>
              <th className="px-2 py-2.5 text-right">
                {renderSortButton("Income", "income")}
              </th>
              <th className="px-2 py-2.5 text-right">
                {renderSortButton("Yield", "yield")}
              </th>
              <th className="px-4 py-2.5 text-right sm:px-6">
                {renderSortButton("Health", "health")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/75">
            {rows.map((holding: Holding) => (
              <tr key={holding.instrument_id} className="group transition-colors hover:bg-surface/60">
                <td className="px-4 py-3 sm:px-6">
                  <Link
                    href={`/portfolio/${encodeURIComponent(holding.ticker)}`}
                    className="flex items-center gap-2.5"
                  >
                    <HoldingAvatar ticker={holding.ticker} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] font-semibold tracking-[-0.01em] text-foreground group-hover:text-accent">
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
                <td className="numeric px-2 py-3 text-right text-[11.5px] text-muted">
                  {formatShares(holding.quantity)}
                </td>
                <td className="px-2 py-3 text-right">
                  <Money
                    value={holding.price}
                    currency={holding.currency}
                    className="text-[11.5px] text-foreground-soft"
                  />
                  <div className="numeric mt-0.5 text-[9.5px] text-muted-2">
                    avg <Money value={holding.average_cost_nok} decimals={2} />
                  </div>
                </td>
                <td className="px-2 py-3 text-right">
                  <Money
                    value={holding.market_value_nok}
                    decimals={0}
                    className="text-[12px] font-medium text-foreground"
                  />
                </td>
                <td className="px-2 py-3 text-right">
                  <Percent value={holding.weight} className="text-[11.5px] text-muted" />
                </td>
                <td className="px-2 py-3 text-right">
                  <Money
                    value={holding.unrealized_pl_nok}
                    decimals={0}
                    signed
                    className={cn(
                      "text-[11.5px] font-medium",
                      parseNumber(holding.unrealized_pl_nok) >= 0 ? "text-healthy" : "text-danger",
                    )}
                  />
                  <div
                    className={cn(
                      "mt-0.5 text-[9.5px]",
                      parseNumber(holding.unrealized_pct) >= 0 ? "text-healthy/75" : "text-danger/75",
                    )}
                  >
                    <Percent value={holding.unrealized_pct} signed />
                  </div>
                </td>
                <td className="px-2 py-3 text-right">
                  <Money value={holding.income_ttm_nok} decimals={0} className="text-[11.5px]" />
                  <div className="mt-0.5 text-[9.5px] text-muted-2">
                    proj.{" "}
                    <Money value={holding.projected_income_nok} decimals={0} />
                  </div>
                </td>
                <td className="px-2 py-3 text-right">
                  <Percent
                    value={holding.yield_on_cost}
                    decimals={2}
                    className="text-[11.5px] text-foreground-soft"
                  />
                  <div className="mt-0.5 text-[9.5px] text-muted-2">
                    cur. <Percent value={holding.current_yield} decimals={2} />
                  </div>
                </td>
                <td className="px-4 py-3 text-right sm:px-6">
                  <HealthBadge
                    status={holding.health_status}
                    score={holding.health_score}
                    className="ml-auto"
                  />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-6 py-12 text-center text-[12px] text-muted">
                  No holdings match this filter.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface/30 px-5 py-3.5 text-[10.5px] text-muted sm:px-6">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted-2" />
          Cash balance
          <Money
            value={summary.cash_nok}
            decimals={0}
            className="font-medium text-foreground-soft"
          />
        </span>
        <span>
          Total invested{" "}
          <Money
            value={summary.holdings_value_nok}
            decimals={0}
            className="font-medium text-foreground-soft"
          />{" "}
          · Cost basis{" "}
          <Money value={summary.cost_basis_nok} decimals={0} className="font-medium" />
        </span>
      </div>
    </section>
  );
}

"use client";

import { ArrowLeft, ArrowUpRight, Coins, MessageCircle, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { DividendHistoryChart } from "@/components/charts/dividend-history-chart";
import { PriceChart } from "@/components/charts/price-chart";
import { FadeIn } from "@/components/common/fade-in";
import { HealthBadge } from "@/components/common/health-badge";
import { Money, Percent } from "@/components/common/money";
import { ErrorState } from "@/components/common/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { HealthBreakdown } from "@/components/portfolio/health-breakdown";
import { FundamentalsCard } from "@/components/portfolio/fundamentals-card";
import { AddTransactionDialog } from "@/components/portfolio/manual-transaction-dialog";
import { useHoldingDetail, useRefreshData } from "@/hooks/use-app-data";
import { ApiError } from "@/lib/api";
import {
  actionLabel,
  cn,
  formatDate,
  formatShares,
  parseNumber,
} from "@/lib/utils";

type Range = "1m" | "3m" | "1y" | "2y" | "5y";

const rangeOptions: { value: Range; label: string }[] = [
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "1y", label: "1Y" },
  { value: "2y", label: "2Y" },
  { value: "5y", label: "5Y" },
];

function DetailSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-3 w-32" />
        <Skeleton className="mt-4 h-9 w-80 max-w-full" />
        <Skeleton className="mt-3 h-3 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-[122px] rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Skeleton className="h-[430px] rounded-card xl:col-span-8" />
        <Skeleton className="h-[430px] rounded-card xl:col-span-4" />
      </div>
      <Skeleton className="h-[420px] rounded-card" />
    </div>
  );
}

export default function HoldingPage() {
  const params = useParams<{ ticker: string }>();
  const ticker = decodeURIComponent(
    Array.isArray(params.ticker) ? (params.ticker[0] ?? "") : (params.ticker ?? ""),
  );
  const [range, setRange] = useState<Range>("1y");
  const detailQuery = useHoldingDetail(ticker, range);
  const refresh = useRefreshData();

  if (detailQuery.isPending) return <DetailSkeleton />;

  if (detailQuery.isError) {
    const notFound = detailQuery.error instanceof ApiError && detailQuery.error.status === 404;
    if (!notFound) {
      return (
        <div className="space-y-6">
          <PageHeader
            eyebrow="Portfolio"
            title="Holding unavailable"
            description="The holding detail could not be loaded. Nothing has been changed."
          />
          <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
        </div>
      );
    }
    return (
      <div className="surface-card mx-auto mt-10 max-w-lg px-6 py-14 text-center">
        <h1 className="font-display text-[28px] text-foreground">Holding not found</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          {ticker} is not part of the current portfolio. It may have been sold, or the local data
          may have changed.
        </p>
        <Button asChild className="mt-5" variant="secondary">
          <Link href="/portfolio">
            <ArrowLeft /> Back to portfolio
          </Link>
        </Button>
      </div>
    );
  }

  const detail = detailQuery.data;
  const holding = detail.holding;
  const health = detail.health;
  const positive = parseNumber(holding.unrealized_pl_nok) >= 0;
  const upcoming = detail.dividends
    .filter((entry) => entry.ex_date >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => a.ex_date.localeCompare(b.ex_date))
    .slice(0, 3);
  const recent = detail.dividends
    .filter((entry) => entry.status === "PAID")
    .sort((a, b) => b.ex_date.localeCompare(a.ex_date))
    .slice(0, 3);

  return (
    <div>
      <Link
        href="/portfolio"
        className="focus-ring mb-4 inline-flex items-center gap-1.5 rounded-full text-[11px] font-medium text-muted hover:text-foreground"
      >
        <ArrowLeft className="size-3" /> Portfolio
      </Link>
      <PageHeader
        eyebrow={
          <>
            {holding.sector ?? "Unclassified"} · {holding.country ?? "Unknown country"} ·{" "}
            {holding.ticker}
          </>
        }
        title={holding.name}
        description={
          <>
            {formatShares(holding.quantity)} shares held · {holding.is_etf ? "Fund" : "Equity"} ·{" "}
            {holding.currency}
          </>
        }
        actions={
          <>
            <HealthBadge status={holding.health_status} score={holding.health_score} />
            <AddTransactionDialog
              trigger={
                <Button variant="secondary">
                  <Plus /> Add transaction
                </Button>
              }
              defaultTicker={holding.ticker}
            />
            <Button asChild variant="secondary">
              <Link href={`/assistant?ticker=${encodeURIComponent(holding.ticker)}`}>
                <MessageCircle /> Ask
              </Link>
            </Button>
          </>
        }
      />

      {detailQuery.isFetching ? (
        <div className="mt-3 inline-flex items-center gap-1.5 text-[10px] text-muted">
          <RefreshCw className="size-3 animate-spin" /> Updating chart range…
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Position value</div>
          <Money
            value={holding.market_value_nok}
            decimals={0}
            animate
            className="mt-2.5 block text-[23px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2 text-[10.5px] text-muted">
            {formatShares(holding.quantity)} ×{" "}
            <Money value={holding.price} currency={holding.currency} decimals={2} />
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Unrealized P/L</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <Money
              value={holding.unrealized_pl_nok}
              decimals={0}
              signed
              className={cn(
                "text-[23px] font-semibold leading-none tracking-[-0.04em]",
                positive ? "text-healthy" : "text-danger",
              )}
            />
            <Percent
              value={holding.unrealized_pct}
              signed
              className={cn(
                "text-[10.5px] font-medium",
                positive ? "text-healthy" : "text-danger",
              )}
            />
          </div>
          <div className="mt-2 text-[10.5px] text-muted">
            Cost basis <Money value={holding.cost_basis_nok} decimals={0} /> · avg{" "}
            <Money value={holding.average_cost_nok} decimals={2} />
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Income · TTM</div>
          <Money
            value={holding.income_ttm_nok}
            decimals={0}
            animate
            className="mt-2.5 block text-[23px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2 text-[10.5px] text-muted">
            Projected{" "}
            <Money
              value={holding.projected_income_nok}
              decimals={0}
              className="font-medium text-foreground-soft"
            />{" "}
            / yr
          </div>
        </div>
        <div className="rounded-card border border-border bg-card p-4.5 shadow-soft sm:p-5">
          <div className="eyebrow">Yield on cost</div>
          <Percent
            value={holding.yield_on_cost}
            decimals={2}
            className="mt-2.5 block text-[23px] font-semibold leading-none tracking-[-0.04em] text-foreground"
          />
          <div className="mt-2 text-[10.5px] text-muted">
            Current yield <Percent value={holding.current_yield} decimals={2} /> · weight{" "}
            <Percent value={holding.weight} />
          </div>
        </div>
      </div>

      <div className="mt-3 grid items-start gap-3 xl:grid-cols-12 xl:gap-4">
        <div className="space-y-3 xl:col-span-8 xl:space-y-4">
          <FadeIn delay={0.03}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    Price history
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Closing price in {holding.currency} · not a forecast
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <Money
                      value={holding.price}
                      currency={holding.currency}
                      className="text-[15px] font-semibold text-foreground"
                    />
                    <div
                      className={cn(
                        "mt-0.5 text-[10px]",
                        positive ? "text-healthy" : "text-danger",
                      )}
                    >
                      <Money value={holding.day_change_nok} decimals={0} signed /> today
                    </div>
                  </div>
                  <Segmented<Range>
                    value={range}
                    onChange={setRange}
                    size="sm"
                    options={rangeOptions}
                  />
                </div>
              </div>
              <div className="mt-4">
                <PriceChart prices={detail.price_history} currency={holding.currency} />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[10px] text-muted-2">
                <span>
                  Last price {formatDate(holding.price_date, { month: "short", day: "numeric" })}
                </span>
                {holding.data_warnings.length ? (
                  <span className="text-watch">{holding.data_warnings.join(" ")}</span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-healthy" /> Cached price looks
                    current
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => refresh.mutate()}
                  disabled={refresh.isPending}
                  className="focus-ring inline-flex items-center gap-1 rounded-full font-medium text-accent disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3", refresh.isPending && "animate-spin")} />
                  Refresh data
                </button>
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.08}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    Dividend history
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Per-share payments · hollow bars are expected or estimated
                  </p>
                </div>
                <Coins className="size-4 text-muted-2" />
              </div>
              <div className="mt-4">
                <DividendHistoryChart dividends={detail.dividends} />
              </div>
              <div className="mt-3 grid gap-3 border-t border-border pt-3.5 sm:grid-cols-2">
                <div>
                  <div className="eyebrow mb-2">Upcoming</div>
                  {upcoming.length ? (
                    <div className="space-y-2">
                      {upcoming.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 text-[10.5px]"
                        >
                          <span className="text-muted">
                            {formatDate(entry.ex_date, { month: "short", day: "numeric" })}
                          </span>
                          <span className="flex items-center gap-2">
                            <Money
                              value={entry.amount_per_share}
                              currency={entry.currency}
                              decimals={2}
                              className="font-medium text-foreground-soft"
                            />
                            <Badge variant="outline" className="text-[9px]">
                              {entry.type.toLowerCase()}
                            </Badge>
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10.5px] text-muted">No declared events stored.</p>
                  )}
                </div>
                <div>
                  <div className="eyebrow mb-2">Last paid</div>
                  {recent.length ? (
                    <div className="space-y-2">
                      {recent.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 text-[10.5px]"
                        >
                          <span className="text-muted">
                            {formatDate(entry.ex_date, { month: "short", day: "numeric" })}
                          </span>
                          <Money
                            value={entry.amount_per_share}
                            currency={entry.currency}
                            decimals={2}
                            className="font-medium text-foreground-soft"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10.5px] text-muted">No recorded payments.</p>
                  )}
                </div>
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.14}>
            <section className="overflow-hidden rounded-card border border-border bg-card shadow-soft">
              <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                    Recent transactions
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Rebuilt from statements, manual entries and imports
                  </p>
                </div>
                <AddTransactionDialog
                  defaultTicker={holding.ticker}
                  trigger={
                    <Button variant="ghost" size="sm">
                      Add
                    </Button>
                  }
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px]">
                  <thead>
                    <tr className="border-y border-border bg-surface/40 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                      <th className="px-5 py-2 text-left sm:px-6">Date</th>
                      <th className="px-2 py-2 text-left">Type</th>
                      <th className="px-2 py-2 text-right">Quantity</th>
                      <th className="px-2 py-2 text-right">Price</th>
                      <th className="px-2 py-2 text-right">Total</th>
                      <th className="px-5 py-2 text-right sm:px-6">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/75">
                    {detail.transactions.slice(0, 8).map((transaction) => (
                      <tr key={transaction.id} className="hover:bg-surface/60">
                        <td className="px-5 py-2.5 text-[11px] text-muted sm:px-6">
                          {formatDate(transaction.trade_date)}
                        </td>
                        <td className="px-2 py-2.5">
                          <span className="text-[11px] font-medium text-foreground-soft">
                            {actionLabel(transaction.type)}
                          </span>
                        </td>
                        <td className="numeric px-2 py-2.5 text-right text-[11px] text-muted">
                          {transaction.quantity ? formatShares(transaction.quantity) : "—"}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {transaction.price ? (
                            <Money
                              value={transaction.price}
                              currency={transaction.currency}
                              className="text-[11px]"
                            />
                          ) : (
                            <span className="text-[11px] text-muted">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {transaction.total ? (
                            <Money
                              value={transaction.total}
                              currency={transaction.currency}
                              className="text-[11px] font-medium"
                            />
                          ) : (
                            <span className="text-[11px] text-muted">—</span>
                          )}
                        </td>
                        <td className="px-5 py-2.5 text-right sm:px-6">
                          <Badge variant="outline" className="text-[9px]">
                            {transaction.source.toLowerCase()}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                    {detail.transactions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-10 text-center text-[12px] text-muted">
                          No transactions recorded for this holding.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          </FadeIn>
        </div>

        <div className="space-y-3 xl:col-span-4 xl:space-y-4">
          <FadeIn delay={0.05}>
            {health ? (
              <HealthBreakdown health={health} />
            ) : (
              <div className="rounded-card border border-border bg-card p-6 shadow-soft">
                <h2 className="text-[15px] font-semibold text-foreground">Dividend health</h2>
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                  No health assessment exists yet. Refresh market data to attempt one; missing
                  data will be shown as insufficient rather than guessed.
                </p>
              </div>
            )}
          </FadeIn>
          <FadeIn delay={0.1}>
            <FundamentalsCard fundamentals={detail.fundamentals} />
          </FadeIn>
          <FadeIn delay={0.14}>
            <section className="rounded-card border border-border bg-card p-5 shadow-soft sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold tracking-[-0.025em] text-foreground">
                  Income context
                </h2>
                <Link
                  href="/dividends"
                  className="focus-ring inline-flex items-center gap-1 text-[10.5px] font-medium text-accent"
                >
                  Calendar <ArrowUpRight className="size-3" />
                </Link>
              </div>
              <div className="mt-4 space-y-2.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted">TTM income</span>
                  <Money value={holding.income_ttm_nok} decimals={0} className="font-medium" />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">Projected annual</span>
                  <Money
                    value={holding.projected_income_nok}
                    decimals={0}
                    className="font-medium"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">Latest dividend</span>
                  <span className="text-foreground-soft">
                    {recent[0]
                      ? `${formatDate(recent[0].ex_date, { month: "short", year: "numeric" })}`
                      : "—"}
                  </span>
                </div>
              </div>
              <p className="mt-4 border-t border-border pt-3 text-[9.5px] leading-relaxed text-muted-2">
                Dividend amounts are gross unless a withholding amount is separately recorded.
                Tax estimates are informational only.
              </p>
            </section>
          </FadeIn>
        </div>
      </div>
    </div>
  );
}
